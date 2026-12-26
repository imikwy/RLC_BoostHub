// @ts-check
"use strict";

/**
 * One world, many lives. A career's save holds two things: the world (players, clubs, matches, events, the date) and
 * one person's life in it (mail, contract talks, the manager's chat, socials, money, training). In a career together
 * the host's hub keeps the world; every member's hub keeps the member's own life, and shows both as one career, with
 * the member as its user. So everything the game and BoostHub do for "you" works for every member as it is.
 *
 *   worldOf(state)            the world of a career, as it travels
 *   settle(state, world, pid) puts a world into a member's career, in place: their life and their own player's
 *                             progress stay, the member is the user
 *   live(state, world, o)     the days that passed in the world, lived through by the member: the game's own day runs
 *                             in their career (their mail, manager, objectives, sponsors ...), then the world is the
 *                             host's again
 *   mine(state)               what the member's hub says about their own player (progress from training ...)
 *   accept(world, pid, m, o)  the host takes that, within what a day allows
 *
 * All of it pure: the game's functions come in as `engine`.
 */

/** the fields of a save that are the world's; every other one belongs to the person */
const WORLD = [
  "leagueName", "regions", "teams", "players", "fixtures", "events", "regionEvents", "news", "headlines", "intl", "ranking", "splitRanking", "regionResults",
  "comebacks", "currentDate", "startDate", "season", "seasonStart", "calendar", "economy", "real", "rosterYear", "realism", "seriesLength", "difficulty", "botSystem", "duels",
];
/** of a player's record, what only their own hub changes (training, their audience); the rest is the world's */
const OWN = ["rating", "ratingExact", "strengthProgress", "potential", "followers", "econ"];
/** what they decide themselves about their own player (a new contract, asking for a move); the host carries it out */
const SELF = ["wage", "contractSeasons", "asking", "wantsOut", "refusing", "signedDate"];
/** BoostHub's own data in a save that is about the world, not about one person */
const WORLD_PLUGINS = ["records", "awards", "tournaments", "nations", "ewc", "profiles"];

const copy = (/** @type {any} */ v) => (v === undefined ? undefined : structuredClone(v));
const byId = (/** @type {any[]} */ list, /** @type {any} */ id) => (Array.isArray(list) ? list.find((x) => x && Number(x.id) === Number(id)) : null) || null;

/** @param {any} state a career */
function worldOf(state) {
  /** @type {any} */ const w = {};
  for (const k of WORLD) if (state[k] !== undefined) w[k] = state[k];
  // the duels (1v1, 2v2) keep their sides apart from the clubs; which one is "mine" is the host's own matter: a member
  // is in them like every other player, their matches are the world's
  if (w.duels && Array.isArray(w.duels.sides) && w.duels.sides.some((/** @type {any} */ x) => x && x.entry)) w.duels = { ...w.duels, sides: w.duels.sides.map((/** @type {any} */ x) => (x && x.entry ? (({ entry, ...rest }) => rest)(x) : x)) };
  w.nextId = state.nextId;
  w.schema = state.schemaVersion;
  const own = (state.rlcCore && state.rlcCore.plugins) || {};
  /** @type {any} */ const plugins = {};
  for (const id of WORLD_PLUGINS) if (own[id]) plugins[id] = own[id];
  // what the people of this world went through together (club.js), kept by this plugin in the same place
  if (own.together && own.together.data && own.together.data.book) w.book = own.together.data.book;
  w.boost = plugins;
  w.fixtures = (w.fixtures || []).map((/** @type {any} */ f) => {
    if (!f || (!("userPlayed" in f) && !(f.games || []).some((/** @type {any} */ g) => g && g.you))) return f;
    const { userPlayed, ...rest } = f;
    if (rest.games) rest.games = rest.games.map((/** @type {any} */ g) => (g && g.you ? (({ you, ...x }) => x)(g) : g));
    return rest;
  });
  // nobody is "the user" of a world
  w.players = (w.players || []).map((/** @type {any} */ p) => {
    if (!p || !("isUser" in p)) return p;
    const { isUser, ...rest } = p;
    return rest;
  });
  return w;
}

/**
 * Is this a world somebody can live in? It comes from another hub: a broken one, or one of another version of the game,
 * must never get into a save. @param {any} w @param {number} pid the member's player @param {number} [schema] ours
 */
function sound(w, pid, schema) {
  if (!w || typeof w !== "object" || !["players", "teams", "fixtures", "events"].every((k) => Array.isArray(w[k]))) return false;
  if (!/^\d{4}-\d\d-\d\d$/.test(String(w.currentDate)) || !(Number(w.season) >= 1)) return false;
  if (schema && Number(w.schema) !== Number(schema)) return false;
  const me = byId(w.players, pid);
  const club = me && byId(w.teams, me.teamId);
  return !!club && Array.isArray(club.playerIds) && w.teams.every((/** @type {any} */ t) => t && Array.isArray(t.playerIds));
}

/**
 * The world into a member's career, in place. The object stays the same: the game and every plugin hold it.
 * @param {any} state the member's career @param {any} world @param {number} pid the member's player
 * @param {{ mine?: boolean }} [o] mine: false takes the world's word for the member's own player too (joining)
 */
function settle(state, world, pid, o = {}) {
  if (!byId(world.players, pid)) return null; // before anything is replaced
  const before = byId(state.players, pid);
  /** @type {any} */ const own = {};
  if (before && o.mine !== false) for (const k of OWN) if (before[k] !== undefined) own[k] = before[k];
  for (const k of WORLD) {
    if (world[k] === undefined) delete state[k];
    else state[k] = copy(world[k]);
  }
  for (const p of state.players || []) if (p) delete p.isUser;
  const me = byId(state.players, pid);
  if (!me) return null;
  Object.assign(me, own);
  me.isUser = true;
  state.mode = "player";
  state.userPlayerId = me.id;
  state.userTeamId = me.teamId;
  const club = byId(state.teams, me.teamId);
  if (club && club.region) state.userRegion = club.region;
  state.nextId = Math.max(Number(state.nextId) || 0, Number(world.nextId) || 0);
  // "you" in every match they played, whatever club it was for
  for (const f of state.fixtures || []) {
    if (!f || !f.played || !f.games) continue;
    const team = lineOf(f, f.homeId).includes(Number(pid)) ? f.homeId : lineOf(f, f.awayId).includes(Number(pid)) ? f.awayId : null;
    if (team != null) asYours(f, pid, team);
  }
  if (world.book) {
    state.rlcCore = state.rlcCore || {};
    const p = (state.rlcCore.plugins = state.rlcCore.plugins || {});
    p.together = p.together || { v: 1, data: {} };
    p.together.data = { ...(p.together.data || {}), book: copy(world.book) };
  }
  if (world.boost && Object.keys(world.boost).length) {
    state.rlcCore = state.rlcCore || {};
    state.rlcCore.plugins = state.rlcCore.plugins || {};
    for (const id of WORLD_PLUGINS) if (world.boost[id]) state.rlcCore.plugins[id] = copy(world.boost[id]);
  }
  return me;
}

/** the games of a match the member's club played, from the club's side @param {any} f @param {number} teamId */
function seriesOf(f, teamId) {
  const home = f.homeId === teamId;
  let us = 0;
  let them = 0;
  for (const g of f.games || []) {
    const h = Number(g.homeGoals) || 0;
    const a = Number(g.awayGoals) || 0;
    if (h === a) continue;
    if (h > a === home) us++;
    else them++;
  }
  return { us, them, won: us > them };
}

/** who played for a club in a match, by its scoreboards @param {any} f @param {number} teamId */
function lineOf(f, teamId) {
  const key = f.homeId === teamId ? "homeLines" : "awayLines";
  const ids = new Set();
  for (const g of f.games || []) for (const l of g[key] || []) if (l && l.id != null) ids.add(Number(l.id));
  if (!ids.size && f.rlcEvent && f.rlcEvent.lineups) for (const id of f.rlcEvent.lineups[teamId] || []) ids.add(Number(id));
  return [...ids];
}

/** a match as the member sees it: the game keeps "you" with every game of the user's matches @param {any} f @param {number} pid @param {number} teamId */
function asYours(f, pid, teamId) {
  const key = f.homeId === teamId ? "homeLines" : "awayLines";
  let played = false;
  for (const g of f.games || []) {
    const l = (g[key] || []).find((/** @type {any} */ x) => x && Number(x.id) === Number(pid));
    if (l) {
      g.you = { goals: Number(l.goals) || 0, assists: Number(l.assists) || 0, saves: Number(l.saves) || 0, shots: Number(l.shots) || 0 };
      played = true;
    } else delete g.you;
  }
  f.userPlayed = played;
  return played;
}

/**
 * What a match of the club does to one of its people: the manager's trust and words, their standing, their form, the
 * objectives, the question what they want to post. The game's own functions, in the game's order (seriesAfterGame).
 * @param {any} state the member's career, the world settled @param {any} f @param {{ pid: number, league: Record<string, Function>, rand: any, log?: any }} o
 */
function afterSeries(state, f, o) {
  const { league, rand, pid } = o;
  const me = byId(state.players, pid);
  if (!me || (f.homeId !== me.teamId && f.awayId !== me.teamId)) return null;
  const side = !!(f.rlcEvent && f.rlcEvent.owner) || !!f.friendly;
  const line = lineOf(f, me.teamId);
  const played = asYours(f, pid, me.teamId);
  const { won } = seriesOf(f, me.teamId);
  const sum = { goals: 0, assists: 0 };
  for (const g of f.games || []) if (g.you) (sum.goals += g.you.goals), (sum.assists += g.you.assists);
  const mvp = Number(f.mvpId) === Number(pid);
  const run = (/** @type {string} */ name, /** @type {any[]} */ ...a) => {
    if (typeof league[name] !== "function") return;
    try {
      league[name](state, ...a);
    } catch (e) {
      if (o.log) o.log(`after a match together: ${name}`, e);
    }
  };
  if (!side) run("standingAfterSeries", f, won, line);
  if (played) {
    run("adjustUserStrength", won, sum.goals + sum.assists, rand);
    if (!side) {
      run("trustFromSeries", won, mvp);
      run("careerChatAfterSeries", f, won, line);
    }
  }
  run("openUserPostPrompt", rand, f, { goals: sum.goals, assists: sum.assists, won, gained: 0, played });
  if (!side) run("settleObjectives");
  return { won, played, mvp, ...sum };
}

/**
 * The member lives through what passed in the world.
 * @param {any} state the member's career @param {any} world the host's, newer
 * @param {{ pid: number, engine: any, rand: any, league?: Record<string, Function>, day?: (state: any) => any, onDay?: (date: string) => void, max?: number, newSeason?: (state: any) => any, log?: (m: string, e?: any) => void }} o
 *   league: the engine's functions, the private ones too (afterSeries); day: how a day is advanced (the game's own way, with every plugin's part in it); without: engine.advance
 * @returns {{ days: number, season: boolean, matches: any[], own: { teamId?: number, self: any } | null }} own: what the days decided about the
 *   member's own player (a move that was agreed, a new contract): the world does not know it yet
 */
function live(state, world, o) {
  const { engine, rand, pid } = o;
  const from = String(state.currentDate);
  const to = String(world.currentDate);
  // what I know the result of already; a match can be drawn and played on one day, so it need not have been open here
  const known = new Set((state.fixtures || []).filter((/** @type {any} */ f) => f && f.played).map((/** @type {any} */ f) => f.id));
  const me0 = byId(state.players, pid);
  const club = me0 ? me0.teamId : null;
  const over = Number(world.season) > Number(state.season);
  if (over) {
    // the summer: their own review, contract and promises; the new season's world comes from the host
    try {
      (o.newSeason || ((/** @type {any} */ s) => engine.startNextSeason(s, rand)))(state);
    } catch (e) {
      if (o.log) o.log("a new season of the career together", e);
    }
  }
  settle(state, world, pid);
  const all = { ...engine, ...(o.league || {}) };
  const matches = (state.fixtures || [])
    .filter((/** @type {any} */ f) => f && f.played && !known.has(f.id) && (f.homeId === club || f.awayId === club))
    .sort((/** @type {any} */ a, /** @type {any} */ b) => String(a.date).localeCompare(String(b.date)) || a.id - b.id);
  const told = matches.map((/** @type {any} */ f) => ({ fixture: f, ...seriesOf(f, /** @type {number} */ (club)), you: afterSeries(state, f, { pid, league: all, rand, log: o.log }) }));
  let days = 0;
  /** @type {any} */ let own = null;
  if (to > from) {
    const was = byId(state.players, pid);
    const start = was ? { teamId: was.teamId, self: Object.fromEntries(SELF.map((k) => [k, copy(was[k])])) } : null;
    // the days once more, in the member's own life. The world already knows every result, so nothing is played twice;
    // what the day changes in the world is put right again at the end
    state.currentDate = from;
    const step = o.day || ((/** @type {any} */ s) => engine.advance(s, rand, "day"));
    for (let i = 0; i < (o.max || 400) && String(state.currentDate) < to; i++) {
      const was = String(state.currentDate);
      try {
        step(state);
      } catch (e) {
        if (o.log) o.log(`a day of the career together (${was})`, e);
        state.currentDate = engine.addDays(was, 1);
      }
      if (String(state.currentDate) === was) state.currentDate = engine.addDays(was, 1); // held by a match that is played in the world
      days++;
      if (o.onDay) o.onDay(String(state.currentDate));
    }
    const now = byId(state.players, pid);
    if (now && start) {
      const self = Object.fromEntries(SELF.filter((k) => JSON.stringify(now[k]) !== JSON.stringify(start.self[k])).map((k) => [k, now[k] === undefined ? null : copy(now[k])]));
      const moved = now.teamId !== start.teamId && !!byId(world.teams, now.teamId);
      if (moved || Object.keys(self).length) own = { self, ...(moved ? { teamId: now.teamId } : {}) };
    }
    settle(state, world, pid);
  }
  return { days, season: over, matches: told, own };
}

/** what the member's hub knows best about their own player @param {any} state */
function mine(state) {
  const p = byId(state.players, state.userPlayerId);
  if (!p) return null;
  /** @type {any} */ const m = {};
  for (const k of OWN) if (p[k] !== undefined) m[k] = copy(p[k]);
  return m;
}

/**
 * The host takes a member's own progress into the world, within reason: a rating moves a little per day, never past
 * the career's cap, and only ever on the member's own player.
 * @param {any} state the host's career @param {number} pid @param {any} m from mine()
 * @param {{ days?: number, cap?: number, base?: any }} [o] base: the player's numbers when this day began (the room counts from there, not from
 *   the last message)
 */
function accept(state, pid, m, o = {}) {
  const p = byId(state.players, pid);
  if (!p || !m || typeof m !== "object") return false;
  const room = 1 + Math.min(30, Math.max(0, o.days || 0));
  const cap = o.cap || 99;
  const n = (/** @type {any} */ v) => (typeof v === "number" && isFinite(v) ? v : null);
  const near = (/** @type {string} */ k, /** @type {number} */ lo, /** @type {number} */ hi, /** @type {number} */ step) => {
    const v = n(m[k]);
    const now = n(o.base ? o.base[k] : p[k]) ?? n(p[k]);
    if (v == null) return;
    p[k] = Math.max(lo, Math.min(hi, now == null ? v : Math.max(now - step, Math.min(now + step, v))));
  };
  near("rating", 1, cap, room);
  near("ratingExact", 1, cap, room);
  near("strengthProgress", 0, 1, 1);
  near("potential", 1, 99, room);
  const f = n(m.followers);
  if (f != null) p.followers = Math.max(0, Math.min(1e9, Math.round(Math.min(f, (Number((o.base || p).followers) || 0) * 1.6 + 20000 * room))));
  return true;
}

/** the parts of a save that are the person's own @param {any} state */
function lifeOf(state) {
  /** @type {any} */ const l = {};
  for (const [k, v] of Object.entries(state)) if (!WORLD.includes(k) && k !== "nextId") l[k] = v;
  return l;
}

module.exports = { sound, SELF, lineOf, asYours, afterSeries, WORLD, OWN, WORLD_PLUGINS, worldOf, lifeOf, settle, live, mine, accept, seriesOf, byId };
