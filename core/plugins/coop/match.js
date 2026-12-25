// @ts-check
"use strict";

/**
 * One co-op match from start to kickoff, step by step (the plugin's status.json tells where the game is).
 *
 * Host (hostMatch):
 *   game     Rocket League at its menu, our plugin answering, RLBot's link on (game.js prepare)
 *   lobby    our plugin makes the game the LAN server of the match ("coop" host) and waits for "listening"
 *   joining  every friend is told to join ("match:join"); waits for all of them in the match (their "match:joined"
 *            and the plugin's count of humans)
 *   bots     RLBot brings the bots (game.js spawnBots, ContinueAndSpawn); waits for the plugin's count of bots
 *   kickoff  "coop" start: 0:0, the full clock, a fresh kickoff for everyone
 *   playing  from here on the plugin's "coop-result" event counts the match (main.js)
 * Any step that does not come in time ends the start with a why; nothing is counted then.
 *
 * Friend (joinMatch): the hub's tunnel opens the local game port, our plugin joins ("coop" join) and says when the
 * game is in; the friend's name in Rocket League goes back to the host (for the scoreboard).
 *
 * Everything it needs comes in through `io`, so the steps run in tests without a game.
 */

const T = {
  lobby: 90 * 1000,
  joining: 4 * 60 * 1000,
  bots: 90 * 1000,
  botsLoad: 60 * 1000,
  // bots nobody hears from (the original bots, Rocket League's own): they need about this long to load
  botsQuiet: 15 * 1000,
  kickoff: 20 * 1000,
  join: 4 * 60 * 1000,
};
const POLL_MS = 500;
/** Rocket League (our plugin) silent this long during a start: it was closed or crashed */
const GONE_MS = 10 * 1000;

class Stop extends Error {
  constructor(why) {
    super(why);
    this.why = why;
  }
}

/**
 * @param {{ id: string, num: number, mode: number, friends: { id: string, name: string }[], cars: any[], seconds?: number }} m
 * @param {{
 *   prepare: (say: (msg: string) => void, cancelled: () => boolean) => Promise<{ ok: boolean, why?: string }>,
 *   spawnBots: (cars: any[]) => Promise<{ ok: boolean, why?: string }>,
 *   reports?: (cars: any[]) => number,   how many of these bots say when they have loaded (all, when not given)
 *   bmSend: (body: any) => boolean,
 *   status: () => any,
 *   tell: (friendId: string, type: string, body: any) => void,
 *   joined: () => Map<string, { name: string }>,
 *   failed: () => Map<string, string>,
 *   stage: (stage: string, info?: any) => void,
 *   cancelled: () => boolean,
 *   sleep?: (ms: number) => Promise<void>,
 *   now?: () => number,
 *   log?: any,
 *   times?: Partial<typeof T>,
 * }} io
 * @returns {Promise<{ ok: boolean, why?: string, names?: { me: string, friends: Record<string, string> } }>}
 */
async function hostMatch(m, io) {
  const sleep = io.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = io.now || Date.now;
  const times = { ...T, ...(io.times || {}) };
  const coop = () => {
    const s = io.status() || {};
    const c = s.coop && s.coop.role === "host" && Number(s.coop.match) === m.num ? s.coop : null;
    return { alive: !!s.alive, c };
  };
  /** wait until test() is true; a failed plugin phase, a closed game or a cancel stops it */
  let silentSince = 0;
  const until = async (ms, test, why) => {
    const end = now() + ms;
    for (;;) {
      if (io.cancelled()) throw new Stop("cancelled");
      const { alive, c } = coop();
      if (alive) silentSince = 0;
      else if (!silentSince) silentSince = now();
      else if (now() - silentSince > GONE_MS) throw new Stop("game: closed");
      if (c && (c.phase === "failed" || c.phase === "left")) throw new Stop(c.why ? `game: ${c.why}` : "game");
      const r = test();
      if (r) return r;
      if (now() > end) throw new Stop(why);
      await sleep(POLL_MS);
    }
  };
  const humans = 1 + m.friends.length;
  try {
    io.stage("game");
    const g = await io.prepare((msg) => io.stage("game", { msg }), io.cancelled);
    if (!g.ok) throw new Stop(g.why || "game");

    io.stage("lobby");
    // the arena: the career game's own (its event's arena for this game), else the plugin's default stadium
    // friends at the other club of a career match play orange (team 1): the plugin keeps them there
    const orangeHumans = m.friends.filter((f) => f.team === 1).length;
    const host = { cmd: "coop", action: "host", match: m.num, teamSize: m.mode, humans, orangeHumans, timeout: Math.round(times.joining / 1000) + 60, lan: !!io.lanLobby, freeplay: io.freeplay | 0 };
    if (typeof m.map === "string" && /^[A-Za-z0-9_]{3,40}$/.test(m.map)) host.map = m.map;
    if (!io.bmSend(host)) throw new Stop("plugin");
    await until(times.lobby, () => {
      const { c } = coop();
      return c && (c.phase === "listening" || c.phase === "playing");
    }, "lobby");

    io.stage("joining");
    for (const f of m.friends) io.tell(f.id, "match:join", { match: m.id, mode: m.mode, kind: m.kind || "ranked", label: m.label || "", ...(f.playerName ? {playerName:f.playerName,clanNames:m.clanNames,clanScored:m.clanScored,blueName:m.blueName,orangeName:m.orangeName} : {}), team: f.team === 1 ? 1 : 0 });
    await until(times.joining, () => {
      const bad = [...io.failed().entries()].find(([id]) => m.friends.some((f) => f.id === id));
      if (bad) throw new Stop(`friend: ${bad[1] || "join"}`);
      const { c } = coop();
      const all = m.friends.every((f) => io.joined().has(f.id));
      return all && c && Number(c.humans) >= humans;
    }, "joining");

    io.stage("bots");
    if (m.cars.length) {
      // the lobby's map with them: RLBot keeps the running match only on its own map (else it loads one over it)
      const b = await io.spawnBots(m.cars, typeof m.map === "string" && /^[A-Za-z0-9_]{3,40}$/.test(m.map) ? m.map : "Stadium_P");
      if (!b.ok) throw new Stop(b.why || "bots");
      await until(times.bots, () => {
        const { c } = coop();
        return c && Number(c.bots) >= m.cars.length;
      }, "bots");
      // the kickoff waits until every bot has loaded its brain (the bots' relay tells the plugin, "botsReady"),
      // else they stand still at the start; at most botsLoad, then it goes on anyway. The original bots have no relay
      // and never say it: everybody played a whole minute with them, and then the match was put back to 0:0 (17 of 17
      // co-op matches in a user's log, "the first minute or two of each series"). They get a short fixed time.
      const tell = io.reports ? Math.max(0, Math.min(m.cars.length, Number(io.reports(m.cars)) || 0)) : m.cars.length;
      const quietEnd = tell < m.cars.length ? now() + Math.min(times.botsQuiet, times.botsLoad) : 0;
      const loadEnd = now() + times.botsLoad;
      for (;;) {
        if (io.cancelled()) throw new Stop("cancelled");
        const { c } = coop();
        if (c && (c.phase === "failed" || c.phase === "left")) throw new Stop(c.why ? `game: ${c.why}` : "game");
        if (c && (Number(c.botsReady) || 0) >= tell && now() >= quietEnd) break;
        if (now() > loadEnd) {
          if (io.log) io.log.warn(`co-op: ${m.id}: ${c ? Number(c.botsReady) || 0 : 0}/${tell} bots said they loaded; the kickoff goes on`);
          break;
        }
        await sleep(POLL_MS);
      }
    }

    io.stage("kickoff");
    io.bmSend({ cmd: "coop", action: "start", match: m.num, how: "reset", seconds: m.seconds || 300 });
    await until(times.kickoff, () => {
      const { c } = coop();
      return c && c.phase === "playing";
    }, "kickoff");

    io.stage("playing");
    const { c } = coop();
    const friends = {};
    for (const f of m.friends) friends[f.id] = (io.joined().get(f.id) || {}).name || "";
    const teams = {};
    for (const f of m.friends) teams[f.id] = f.team === 1 ? 1 : 0;
    return { ok: true, names: { me: (c && c.me) || "", friends, teams } };
  } catch (e) {
    const why = e instanceof Stop ? e.why : "error";
    if (!(e instanceof Stop) && io.log) io.log.error("co-op match failed:", e);
    io.bmSend({ cmd: "coop", action: "stop", match: m.num });
    return { ok: false, why };
  }
}

/**
 * @param {{ id: string, mode: number }} m
 * @param {{ openJoin: () => Promise<boolean>, bmSend: (body: any) => boolean, status: () => any, cancelled: () => boolean,
 *           num: number, sleep?: (ms: number) => Promise<void>, now?: () => number, times?: Partial<typeof T> }} io
 * @returns {Promise<{ ok: boolean, why?: string, name?: string }>}
 */
async function joinMatch(m, io) {
  const sleep = io.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const now = io.now || Date.now;
  const times = { ...T, ...(io.times || {}) };
  if (!(await io.openJoin())) return { ok: false, why: "port" };
  if (!io.bmSend({ cmd: "coop", action: "join", match: io.num, port: 7777, team: m.team === 1 ? 1 : 0, timeout: Math.round(times.join / 1000), freeplay: io.freeplay | 0 })) return { ok: false, why: "plugin" };
  const end = now() + times.join;
  let silentSince = 0;
  for (;;) {
    if (io.cancelled()) {
      io.bmSend({ cmd: "coop", action: "stop", match: io.num });
      return { ok: false, why: "cancelled" };
    }
    const s = io.status() || {};
    if (s.alive) silentSince = 0;
    else if (!silentSince) silentSince = now();
    else if (now() - silentSince > GONE_MS) return { ok: false, why: "closed" };
    const c = s.coop && s.coop.role === "join" && Number(s.coop.match) === io.num ? s.coop : null;
    if (c && c.phase === "joined") return { ok: true, name: String(c.me || "") };
    if (c && c.phase === "failed") return { ok: false, why: c.why || "join" };
    if (now() > end) {
      io.bmSend({ cmd: "coop", action: "stop", match: io.num });
      return { ok: false, why: "join" };
    }
    await sleep(POLL_MS);
  }
}

/** a match's number for the plugin (the plugin takes whole numbers): stable for the match's id */
function numOf(id) {
  let h = 2166136261;
  for (const ch of String(id)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return 100000 + (h % 1900000000);
}

/**
 * The plugin's scoreboard as ranked takes it: the host's team is blue. names: the host's and each friend's name in
 * Rocket League (from the plugin); bots by the names RLBot gave them (the career's names).
 * Returns { won, score, ot, me, friends: { id: line }, bots: [line] } with line { name, team, goals, ... }.
 */
function readResult(ev, names) {
  const players = Array.isArray(ev && ev.players) ? ev.players : [];
  const humans = players.filter((p) => p && !p.bot);
  const take = (name) => {
    const i = humans.findIndex((p) => p.name === name);
    return i >= 0 ? humans.splice(i, 1)[0] : null;
  };
  const nextOn = (team) => {
    const i = humans.findIndex((p) => p.team === team);
    return i >= 0 ? humans.splice(i, 1)[0] : null;
  };
  const nextBlue = () => nextOn(0);
  const teams = (names && names.teams) || {};
  let me = (names && names.me && take(names.me)) || null;
  const friends = {};
  for (const [id, n] of Object.entries((names && names.friends) || {})) friends[id] = (n && take(n)) || null;
  // a name that did not match (renamed in the game): the humans left on blue, in order
  if (!me) me = nextBlue();
  // a friend at the other club: the humans left on orange
  for (const id of Object.keys(friends)) if (!friends[id]) friends[id] = nextOn(teams[id] === 1 ? 1 : 0);
  const blue = Number(ev && ev.blue) || 0;
  const orange = Number(ev && ev.orange) || 0;
  return {
    won: blue > orange,
    score: [blue, orange],
    ot: !!(ev && ev.overtime),
    me,
    friends,
    bots: players.filter((p) => p && p.bot),
  };
}

/**
 * The "game-menu" command of a co-op match for our BakkesMod plugin: our pause and end menu, and in ranked the quick
 * chat of the PC that hosts (quick: ranked's settings with a token). null: nothing to send (menu off, no quick chat).
 */
function menuCommand({ on, mode, career, label, canSearch, quick, clan, lang, me, end }) {
  if (!on && !quick) return null;
  const kind = career ? "career" : "ranked";
  return {
    cmd: "game-menu",
    // the player goes by their career name, not by their Epic one
    ...(me ? { playerName: String(me).slice(0, 32) } : {}),
    ...(clan || {}),
    // nothing reads a co-op match's quick chat file: none is written
    ...(quick && !career ? { quick: { ...quick, file: false } } : {}),
    on: !!on,
    title: career ? String(label || "Co-op").slice(0, 60) : `Ranked ${mode}v${mode} \u00b7 Co-op`,
    kind,
    matchKind: kind,
    canSearch: !career && !!canSearch,
    lang,
    // the menu inside Rocket League shows the result on a page of its own: no end screen over the podium
    ...(end === false ? { endMenu: false } : {}),
  };
}

module.exports = { hostMatch, joinMatch, menuCommand, numOf, readResult, T };
