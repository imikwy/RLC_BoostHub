// @ts-check
"use strict";

/**
 * A career together (main process). What it is made of:
 *   world.js    one world, many lives        session.js  the host's and the members' side
 *   delta.js    what changed since           clock.js    the shared calendar
 *   parcel.js   big things over the line     club.js     training, locker room, bonds
 *   matches.js  everybody's own matches in the one world
 *   plans.js    what they decide together: the plan for a match, a goal, a camp, moving on together
 *   art.js      crests and photos somebody made
 *
 * The one whose career it is hosts: their save is the world. A friend who joins gets a save of their own that holds the
 * same world and their own life in it; it lies beside their other saves and opens like them. When nobody else is here
 * everything works the same for one person: the club's other players train along, sit in the locker room and get to know
 * them.
 *
 * Its pages are in the menu inside Rocket League (ingame/ui/p-together.js). A hub that runs in its own window has none of
 * them, so nothing of this is on there and co-op stays as it was (active).
 */

const W = require("./world");
const D = require("./delta");
const C = require("./club");
const P = require("./plans");
const M = require("./matches");
const ART = require("./art");
const TALK = require("./talk");
const path = require("path");
const { Host, Member } = require("./session");
const { Parcels } = require("./parcel");
const fs = require("fs");

const TICK_MS = 1000;
/** so long a friend's hub may stay silent after we knocked, before we stop waiting for it */
const QUIET_MS = 20000;
/** knocking again while nothing came back (one packet over the link can get lost) */
const KNOCK_MS = 4000;

module.exports = function activate(ctx) {
  const log = ctx.log;
  const store = ctx.store.define({
    version: 1,
    // role: "member" in a save that lives in somebody else's career; link: the pairing; keep: which world it holds
    // fresh: just arrived, their first club is still to be chosen
    defaults: () => ({ role: null, link: null, host: "", keep: null, book: null, talk: null, fresh: false }),
  });
  const safe = (/** @type {string} */ what, /** @type {() => any} */ run, /** @type {any} */ fallback = undefined) => {
    try {
      return run();
    } catch (e) {
      log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const state = () => ctx.game.state();
  const isPlayer = (/** @type {any} */ s) => !!s && Array.isArray(s.players) && s.mode === "player";
  /**
   * On the Road to Pro nobody has a club yet: there friends walk in the user's own team (road-to-pro/duo.js, the co-op
   * plugin's road). A career together begins with the first contract.
   */
  const onRoad = (/** @type {any} */ s) => !!((s && Array.isArray(s.teams) && s.teams.find((/** @type {any} */ t) => t && t.id === s.userTeamId)) || {}).rlcFreeAgent;
  const coop = () => (ctx.services.has("coop") ? ctx.services.get("coop") : null);
  const league = new Proxy({}, { get: (_t, k) => (typeof k === "string" ? ctx.game.get("league", k) : undefined) });
  const rand = Math.random;
  const nameOf = (/** @type {number} */ id) => ((W.byId((state() || {}).players, id) || {}).name || "");

  const active = () => !!(/** @type {any} */ (globalThis).__rlcIngameHost);

  /** @type {Host | null} */ let host = null;
  /** @type {Member | null} */ let member = null;
  let memberLink = "";
  /** a day is being lived through right now (the calendar's own hook lets it pass) */
  let living = false;
  /** everybody is done: the host's next day step goes through */
  let pass = 0;

  const bookOf = (/** @type {any} */ s) => {
    const box = store.get(s);
    if (!box.book || !box.book.bonds) box.book = C.book();
    return box.book;
  };

  // ------------------------------------------------------------------ lines

  /** @type {Map<string, Parcels>} */ const parcels = new Map();
  const line = (/** @type {string} */ id) => {
    let p = parcels.get(id);
    if (!p) {
      p = new Parcels({
        fast: (type, body) => !!(coop() && coop().fast(id, type, body)),
        sure: (type, body) => (coop() ? coop().send(id, type, body) : Promise.resolve(false)),
        onParcel: (kind, data, meta) => safe("a parcel", () => arrived(id, kind, data, meta)),
        onProgress: (_kind, x) => ctx.ui.push("joining", { id, p: x }),
      });
      parcels.set(id, p);
    }
    return p;
  };
  /** a short message: over the link when it is up, else over the relays (never both: the order matters) */
  const tell = (/** @type {string} */ id, /** @type {string} */ type, /** @type {any} */ body) => {
    const c = coop();
    if (!c) return;
    if (!c.fast(id, type, body)) c.send(id, type, body);
  };

  /** @type {Map<string, number>} how often we said hello to somebody since we last heard them */ const hellos = new Map();
  /**
   * Hello to the host. The first goes the short way like everything else. Without an answer the link may only seem to
   * be up (it can carry one direction and lose the other): then over the relays as well, which keep trying by themselves.
   */
  const greet = (/** @type {string} */ id, /** @type {any} */ body) => {
    const c = coop();
    if (!c) return;
    const n = (hellos.get(id) || 0) + 1;
    hellos.set(id, n);
    const fast = c.fast(id, "w:hello", body);
    if (n % 8 === (fast ? 2 : 1)) c.send(id, "w:hello", body);
  };

  ctx.events.on("coop:message", (/** @type {any} */ m) => {
    const { id, type, body } = m || {};
    if (!/^[pwdscm]:/.test(String(type))) return;
    hellos.delete(id);
    safe(`together: ${type}`, () => {
      // big things only from somebody this career has to do with
      const known = active() && ((visit && id === visit.id) || (member && id === memberLink) || mineHere(id));
      // the one we are knocking at: they are there (the wait for a first sign ends), or they say no
      if (visit && id === visit.id) {
        visit.heard = true;
        if (type === "w:no") return void turnedAway(body);
      }
      if (type.startsWith("p:")) return void (known && line(id).got(type, body));
      if (member && id === memberLink && type === "s:bye") return void ((member.shared = null), push());
      if (talkGot(id, type, body)) return;
      if (member && id === memberLink && (type.startsWith("s:") || type === "w:did" || type === "m:did")) {
        living = true;
        try {
          member.got(type, body);
        } finally {
          living = false;
        }
        return;
      }
      if (member && id === memberLink && type === "m:meet") return void met(body);
      if (type === "m:ready") return void readyFrom(id, body);
      if (visit && id === visit.id && type.startsWith("s:")) return void visit.member.got(type, body);
      // somebody knocks and cannot come in (no career of ours open, or not the one they live in): say so at once,
      // they would wait for a world that never comes
      if (!host || !mineHere(id)) return void (type === "w:hello" && active() && tell(id, "w:no", { why: host ? "other" : "closed" }));
      if (type === "c:do") return void doing(host.people.get(id), body);
      if (type === "w:art") return void sendArt(id, body);
      // somebody new: a word at once and over the relays, before the whole world is on its way
      if (type === "w:hello" && !(Number(body && body.rev) > 0)) {
        log.info(`${host.people.get(id).name || "a friend"} comes into this career`);
        coop().send(id, "w:here", {});
      }
      host.got(id, type, body);
      if (type === "w:hello" && coop().reseat) coop().reseat(id);
    });
  });
  ctx.events.on("coop:peer", (/** @type {any} */ p) => safe("somebody came or went", () => peerMoved(p.id, p.online)));

  function peerMoved(/** @type {string} */ id, /** @type {boolean} */ on) {
    if (host) {
      people();
      // their hub going away takes them out; being here is theirs to say (w:hello), a hub in its main menu is not
      if (!on) host.online(id, false);
    }
    if (member && id === memberLink) {
      if (on) member.hello();
      else member.shared = null;
      push();
    }
    push();
  }
  const mineHere = (/** @type {string} */ id) => {
    if (!host) return false;
    if (!host.people.has(id)) people();
    return host.people.has(id);
  };

  // ------------------------------------------------------------------ the host's side

  function openHost(/** @type {any} */ s) {
    bookOf(s);
    host = new Host({
      state,
      tell,
      parcel: (id, kind, data, meta) => line(id).send(kind, data, meta),
      me: () => ({ name: (W.byId(state().players, state().userPlayerId) || {}).name || "" }),
      countdown: () => Number(ctx.settings.get("countdown")) * 1000,
      clubOf: (pid) => clubOf(pid),
      onReady: () => {
        log.info(`everybody ends ${state().currentDate}: ${[...host.people.values()].filter((p) => p.online).map((p) => p.name).join(", ") || "alone"}`);
        pass = Date.now() + 15000;
        ctx.ui.push("go", {});
      },
      onPeople: () => push(),
      open: () => safe("who still plays", () => openPeople(), open.pids),
      // a timer of the host's: a mistake in there is a line in the log, never a window over the game
      later: (fn, ms) => setTimeout(() => safe("the shared world", fn), ms),
      move: (st, pid, to) => move(st, pid, to),
    });
    host.open(Date.now() % 1e9);
    people();
  }

  /** the friends who live in this career, as co-op knows them */
  function people() {
    const c = coop();
    if (!host || !c) return;
    const s = state();
    const now = new Set();
    for (const p of onRoad(s) ? [] : c.peers()) {
      if (!p.mine || !p.here || !p.together || p.pid == null || !W.byId(s.players, p.pid)) continue;
      now.add(p.id);
      const had = host.people.get(p.id);
      if (!had || had.name !== p.name || had.pid !== p.pid) host.add({ id: p.id, name: p.name || nameOf(p.pid), pid: Number(p.pid) });
    }
    for (const id of [...host.people.keys()]) if (!now.has(id)) host.drop(id);
  }

  // ------------------------------------------------------------------ everybody's own matches

  /** who still has a match of today to play (worked out again twice a second at most) */
  let open = { at: 0, pids: new Set() };
  function openPeople() {
    if (Date.now() - open.at < 500) return open.pids;
    const s = state();
    const all = humans();
    const pids = new Set();
    if (isPlayer(s) && all.size > 1)
      for (const f of M.openOf(s, all)) for (const h of M.sides(s, f, all)) pids.add(h.pid);
    if (host && isPlayer(s) && M.ownDuel(s)) pids.add(Number(s.userPlayerId));
    // a match just played is not over before its locker room is: a day that went on there would lose it from the story
    if (host && isPlayer(s) && all.size > 1) {
      for (const k of rooms.values()) if (!k.closed && k.until > Date.now() && k.date === s.currentDate) for (const id of k.asked) if (!k.gone.includes(id) && k.votes[id] == null) pids.add(Number(id));
      if ((s.fixtures || []).slice(-400).some((/** @type {any} */ f) => f && f.played && !seen.has(f.id) && f.date === s.currentDate && [...all.keys()].some((id) => W.lineOf(f, f.homeId).includes(id) || W.lineOf(f, f.awayId).includes(id)))) pids.add(Number(s.userPlayerId));
    }
    open = { at: Date.now(), pids };
    return pids;
  }

  // a match of today that a friend plays in their own Rocket League is not simulated here
  if (ctx.hooks.has("league:simulateFixture"))
    ctx.hooks.around("league:simulateFixture", (/** @type {Function} */ next, /** @type {any[]} */ ...args) => {
      const [s, f] = args;
      if (!living && !waived && host && host.people.size && f && !f.played && f.date === s.currentDate && isPlayer(s) && safe("a friend's match", () => M.held(s, f, humans(), Number(s.userPlayerId)), false)) return undefined;
      return next(...args);
    }, { priority: 1100 });
  else log.warn("league:simulateFixture not found: friends at other clubs cannot play their own matches");
  /** the day ends without the matches nobody started: the world plays them */
  let waived = false;

  /** a member played their match: into the world, and the day's events go on */
  function played(/** @type {string} */ id, /** @type {Buffer} */ data) {
    const s = state();
    const p = host && host.people.get(id);
    const r = p && D.unpack(data);
    if (!p || !r) return;
    const x = M.put(s, r, { by: p.pid, league, rand, log: (m, e) => log.warn(m, e) });
    tell(id, "m:did", { id: r.id, ok: x.ok, why: x.why || "" });
    if (!x.ok) return void log.info(`${p.name}'s match ${r.id} was not taken: ${x.why}`);
    const f = x.fixture;
    log.info(`${p.name} played ${(W.byId(s.teams, f.homeId) || {}).name} - ${(W.byId(s.teams, f.awayId) || {}).name}: ${f.homeWins}:${f.awayWins}`);
    open.at = 0;
    p.owes = 0;
    ctx.game.save();
    ctx.ui.push("world", { days: 0 });
    changed();
    host.check();
  }

  /** the people of this career as everybody sees them: the host's list, or what the host told us */
  const folk = () => {
    if (host) return humans();
    /** @type {Map<number, any>} */ const m = new Map();
    const s = state();
    if (s) m.set(Number(s.userPlayerId), { id: null, pid: Number(s.userPlayerId), online: true });
    for (const p of (member && member.shared && member.shared.people) || []) if (Number(p.pid) !== Number(s.userPlayerId)) m.set(Number(p.pid), { id: p.id, pid: Number(p.pid), online: !!p.online, name: p.name });
    return m;
  };
  /** the player whose career hosts this world */
  const hostPid = () => {
    if (host) return Number(state().userPlayerId);
    const h = ((member && member.shared && member.shared.people) || []).find((/** @type {any} */ p) => p.host);
    return h ? Number(h.pid) : 0;
  };

  /** my match of today (or my next one): who plays along, and in whose Rocket League */
  function mine() {
    const s = state();
    const team = Number(s.userTeamId);
    const today = (s.fixtures || []).filter((/** @type {any} */ x) => M.ours(x) && !x.played && x.date === s.currentDate && (x.homeId === team || x.awayId === team));
    if (!today.length) return null;
    const all = folk();
    const me = Number(s.userPlayerId);
    // the one I am in first; a cup match of a club-mate is theirs
    /** the people who really play in it: with more than three at a club some sit out, and nobody starts it from the bench */
    const lead = (/** @type {any} */ f) => {
      if (!M.ofClubs(f)) return M.leadOf(s, f, all, hostPid());
      const line = new Set([f.homeId, f.awayId].flatMap((id) => safe("a line-up", () => league.lineupFor(s, W.byId(s.teams, id), f), []) || []).map(Number));
      return M.leadOf(s, f, new Map([...all].filter(([pid]) => line.has(Number(pid)))), hostPid()) || M.leadOf(s, f, all, hostPid());
    };
    for (const f of today) {
      const l = lead(f);
      if (l && (l.pid === me || l.with.includes(me))) return { fixture: f, lead: l.pid, with: l.with, mine: l.pid === me, theirs: false };
    }
    const f = today[0];
    const l = lead(f);
    return l ? { fixture: f, lead: l.pid, with: l.with, mine: false, theirs: true } : null;
  }

  /** the friends who come along sit in the party of the one who starts the match, on both hubs without a question */
  let seats = "";
  function seat() {
    const c = coop();
    const s = state();
    if (!c || !c.seat || !isPlayer(s) || s.pendingMatch != null) return;
    const m = mine();
    const team = Number(s.userTeamId);
    // no match today: the host's own club sits together (training on the pitch)
    const pids = m && !m.theirs ? (m.mine ? m.with : []) : host ? [...humans().values()].filter((h) => h.id && h.online && teamOfPlayer(h.pid) === team).map((h) => h.pid) : [];
    const want = pids.map((pid) => c.peers().find((/** @type {any} */ p) => Number(p.pid) === Number(pid) && p.online)).filter(Boolean).map((/** @type {any} */ p) => p.id).slice(0, 5);
    const key = want.join();
    if (key === seats && ticks % 25) return;
    if (c.seat(want)) seats = key;
  }

  /** two members who share a match in the next days get to know each other: then one can host the other */
  const introduced = new Set();
  function introduce() {
    const c = coop();
    if (!host || !c || !c.introduction || host.people.size < 2) return;
    const s = state();
    const all = [...host.people.values()].filter((p) => p.online && p.pid);
    const until = String(ctx.game.get("league", "addDays")(s.currentDate, 5));
    const near = (s.fixtures || []).filter((/** @type {any} */ f) => M.ofClubs(f) && !f.played && f.date >= s.currentDate && f.date <= until);
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const [a, b] = Number(all[i].pid) < Number(all[j].pid) ? [all[i], all[j]] : [all[j], all[i]];
        const key = `${a.id} ${b.id}`;
        if (introduced.has(key)) continue;
        const ta = teamOfPlayer(a.pid);
        const tb = teamOfPlayer(b.pid);
        if (ta !== tb && !near.some((/** @type {any} */ f) => (f.homeId === ta && f.awayId === tb) || (f.homeId === tb && f.awayId === ta))) continue;
        introduced.add(key);
        // the same secret as the last time: two friends have one pairing, however often this career opens
        const d = ctx.data ? ctx.data.get() : {};
        d.met = d.met || {};
        const secret = d.met[key] || c.introduction();
        if (!d.met[key]) {
          d.met[key] = secret;
          for (const k of Object.keys(d.met).slice(0, -2000)) delete d.met[k];
          if (ctx.data) ctx.data.saveNow();
        }
        tell(a.id, "m:meet", { secret, first: true, name: b.name, pid: b.pid });
        tell(b.id, "m:meet", { secret, first: false, name: a.name, pid: a.pid });
        log.info(`${a.name} and ${b.name} share a match soon: introduced`);
      }
  }
  function met(/** @type {any} */ b) {
    const c = coop();
    if (c && c.meet && b && typeof b === "object") c.meet({ secret: String(b.secret), first: b.first === true, name: String(b.name || ""), pid: Number(b.pid), from: memberLink });
  }

  /** who said "ready" for a match somebody else starts: the starter's screen shows it */
  /** @type {Map<number, number>} */ const readyFor = new Map();
  function readyFrom(/** @type {string} */ id, /** @type {any} */ b) {
    const c = coop();
    const p = c && c.peers().find((/** @type {any} */ x) => x.id === id);
    if (!p || p.pid == null || !b) return;
    readyFor.set(Number(p.pid), Number(b.id));
    push();
  }
  function sayReady() {
    const m = mine();
    const c = coop();
    if (!m || m.mine || m.theirs || !c) return { ok: false };
    const p = c.peers().find((/** @type {any} */ x) => Number(x.pid) === m.lead) || (member && m.lead === hostPid() ? { id: memberLink } : null);
    if (!p) return { ok: false, why: "link" };
    readyFor.set(Number(state().userPlayerId), m.fixture.id);
    tell(p.id, "m:ready", { id: m.fixture.id });
    push();
    return { ok: true };
  }

  // a match somebody else starts does not start here too
  if (ctx.hooks.has("main:playMatchRlbot"))
    ctx.hooks.around("main:playMatchRlbot", (/** @type {Function} */ next, /** @type {any[]} */ ...args) => {
      const m = isPlayer(state()) && (host || member) ? safe("whose match", () => mine(), null) : null;
      if (!m || m.mine || Number(m.fixture.id) !== Number(args[0])) return next(...args);
      sayReady();
      const pause = ctx.game.get("main", "pauseUnfinishedMatch");
      if (typeof pause === "function") safe("not my start", () => pause(ctx.t({ de: "{n} startet euer Match.", en: "{n} starts your match." }, { n: nameOf(m.lead) })));
      return undefined;
    }, { priority: 1200 });

  // the people who are here start for their club, wherever it is played; too many of them take turns
  const people3 = (/** @type {any} */ s, /** @type {number} */ team) => {
    const out = [];
    for (const h of folk().values()) if (h.online && teamOfPlayer(h.pid) === team) out.push(Number(h.pid));
    return out;
  };
  const line3 = (/** @type {any} */ s, /** @type {any} */ f, /** @type {number} */ team, /** @type {any} */ ids) => {
    if (living || !(host || member) || !isPlayer(s) || s !== state() || !Array.isArray(ids) || !ids.length || (f && !M.ofClubs(f)) || (f && f.played)) return ids;
    return safe("a line-up", () => {
      const folks = people3(s, team);
      if (!folks.length || (folks.length <= 1 && ids.includes(folks[0]))) return ids;
      const recent = (s.fixtures || []).filter((/** @type {any} */ x) => x && x.played && M.ofClubs(x) && (x.homeId === team || x.awayId === team)).sort((/** @type {any} */ a, /** @type {any} */ b) => String(b.date).localeCompare(String(a.date)) || b.id - a.id).slice(0, 5);
      return M.lineup(ids, { people: folks, recent, team, rating: (id) => Number((W.byId(s.players, id) || {}).rating) || 0 });
    }, ids);
  };
  if (ctx.hooks.has("league:sideLineup")) ctx.hooks.around("league:sideLineup", (/** @type {Function} */ next, /** @type {any} */ s, /** @type {any} */ f, /** @type {any[]} */ ...r) => line3(s, f, Number(s && s.userTeamId), next(s, f, ...r)), { priority: 1100 });
  if (ctx.hooks.has("league:lineupFor")) ctx.hooks.around("league:lineupFor", (/** @type {Function} */ next, /** @type {any} */ s, /** @type {any} */ t, /** @type {any} */ f, /** @type {any[]} */ ...r) => (t && !t.duelSide && !t.national ? line3(s, f, Number(t.id), next(s, t, f, ...r)) : next(s, t, f, ...r)), { priority: 1100 });

  /** a member changes clubs: the game's own transfer, on the terms they agreed on */
  function move(/** @type {any} */ s, /** @type {number} */ pid, /** @type {number} */ to) {
    const p = W.byId(s.players, pid);
    const club = W.byId(s.teams, to);
    const from = p && W.byId(s.teams, p.teamId);
    if (!p || !club || !from) return { ok: false, why: "club" };
    if (s.pendingMatch != null) return { ok: false, why: "match" };
    const wage = p.wage;
    const seasons = p.contractSeasons;
    const done = ctx.game.get("league", "completeTransfer");
    safe("a member's transfer", () => done(s, p, from, club, 0, Math.max(1, Number(seasons) || 1), Number(wage) || 0, rand));
    if (p.teamId !== to) {
      // the game had another view of it (a full squad ...): the friends' choice counts
      for (const t of [from]) (t.playerIds = (t.playerIds || []).filter((/** @type {number} */ x) => x !== pid)), (t.lineup = (t.lineup || []).filter((/** @type {number} */ x) => x !== pid));
      if (!club.playerIds.includes(pid)) club.playerIds.push(pid);
      p.teamId = to;
    }
    // the one whose career this is: their club is the user's club
    if (pid === Number(s.userPlayerId) && s.userTeamId !== to) {
      s.userTeamId = to;
      if (club.region) s.userRegion = club.region;
      if (s.careerRole) s.careerRole = { ...s.careerRole, clubId: to, season: s.season };
    }
    p.wage = wage;
    if (seasons) p.contractSeasons = seasons;
    C.tell(bookOf(s), { date: s.currentDate, kind: "moved", who: [pid], team: to, data: { from: from.id } });
    return { ok: true };
  }

  // ---- crests and photos that were made on the host's PC (art.js)
  const artDir = () => {
    const f = ctx.game.get("main", "saveFilePath");
    return typeof f === "function" ? path.join(path.dirname(f("x")), "..", "custom-art") : null;
  };
  function sendArt(/** @type {string} */ id, /** @type {any} */ b) {
    const dir = artDir();
    const art = dir ? ART.read(state(), dir, b && b.need) : {};
    if (Object.keys(art).length) line(id).send("art", D.pack(art), {});
  }
  let artAt = 0;
  function askArt() {
    const dir = artDir();
    if (!member || !member.shared || !dir || Date.now() - artAt < 20000) return;
    artAt = Date.now();
    const need = ART.missing(state(), dir);
    if (need.length) tell(memberLink, "w:art", { need });
  }
  function takeArt(/** @type {Buffer} */ data) {
    const art = ART.clean(state(), D.unpack(data));
    const w = ctx.game.get("main", "worlds");
    const store = typeof w === "function" ? w() : null;
    if (!Object.keys(art).length || !store || typeof store.materialize !== "function") return;
    store.materialize(art);
    log.info(`${Object.keys(art).length} picture(s) of this career came along`);
    artAt = 0;
    ctx.ui.push("world", { days: 0 });
    ctx.ui.push("pictures", { keys: Object.keys(art) });
  }

  /** which opening of a career this is: the window forgets what belonged to the one before */
  let run = 0;
  let checkTimer = /** @type {any} */ (null);
  /** something in the world may be new: soon, and once for several things */
  function changed() {
    if (!host || checkTimer) return;
    checkTimer = setTimeout(() => {
      checkTimer = null;
      safe("what changed", () => {
        if (!host || !isPlayer(state())) return;
        lockers();
        if ([...host.people.values()].some((p) => p.online)) host.changed();
        else if (host.people.size) host.changed();
        push();
      });
    }, 400);
  }

  // ------------------------------------------------------------------ a member's side

  function openMember(/** @type {any} */ s) {
    const box = store.get(s);
    memberLink = String(box.link || "");
    member = newMember(memberLink, state);
    member.resume(box.keep || {});
    if (!member.pid) member.pid = Number(s.userPlayerId);
    member.hello();
  }

  function newMember(/** @type {string} */ id, /** @type {() => any} */ st) {
    return new Member({
      state: st,
      tell: (type, body) => (type === "w:hello" ? greet(id, body) : tell(id, type, body)),
      parcel: (kind, data, meta) => line(id).send(kind, data, meta),
      engine: league,
      league,
      rand,
      schema: Number(ctx.game.get("league", "SCHEMA_VERSION")) || 0,
      log: (m, e) => log.warn(m, e),
      // a day the game's own way, with every plugin's part in it
      day: (s) => league.advance(s, rand, "day"),
      onWorld: (r) => {
        const s = state();
        const box = store.get(s);
        box.keep = member ? member.keep() : box.keep;
        ctx.game.save();
        news(r);
        ctx.ui.push("world", { days: r.days, season: r.season });
        push();
      },
      onShared: () => push(),
    });
  }

  /** @type {{ id: string, member: Member, resolve: Function, at: number, heard?: boolean } | null} */ let visit = null;

  /** the host cannot let us in right now @param {any} body */
  function turnedAway(body) {
    const v = /** @type {any} */ (visit);
    visit = null;
    push();
    v.resolve({ ok: false, error: body && body.why === "other" ? "other" : "offline" });
  }

  function arrived(/** @type {string} */ id, /** @type {string} */ kind, /** @type {Buffer} */ data, /** @type {any} */ meta) {
    if (visit && visit.id === id && kind === "world") return void settleIn(data, meta);
    if (host && kind === "match" && mineHere(id)) return void played(id, data);
    if (!member || id !== memberLink || !isPlayer(state())) return;
    if (kind === "art") return void takeArt(data);
    tellPlayed(); // a match that ended just now: the world that comes does not know it yet
    living = true;
    try {
      member.parcel(kind, data, meta);
    } finally {
      living = false;
    }
  }

  /**
   * The first time in a friend's career: a save of their own, with the world in it and a life that begins there.
   * It is written like any other save and opened by the window.
   */
  function settleIn(/** @type {Buffer} */ data, /** @type {any} */ meta) {
    const v = /** @type {any} */ (visit);
    visit = null;
    try {
      settle(v, data, meta);
    } catch (e) {
      // whatever went wrong with this world: the one who waits hears it (a join that never answers is a screen that
      // never ends)
      log.warn("a career together: the world could not be taken", e);
      v.resolve({ ok: false, error: "world" });
    }
  }
  function settle(/** @type {any} */ v, /** @type {Buffer} */ data, /** @type {any} */ meta) {
    tell(v.id, "w:bye", {}); // only a look so far: here once the save is open
    const world = D.unpack(data);
    const pid = Number(meta && meta.pid);
    if (!W.sound(world, pid)) return v.resolve({ ok: false, error: "world" });
    // another version of the game keeps its careers in another shape: never mixed
    if (!W.sound(world, pid, Number(ctx.game.get("league", "SCHEMA_VERSION")) || 0)) return v.resolve({ ok: false, error: "version" });
    const me = W.byId(world.players, pid);
    const peer = (coop() ? coop().peers() : []).find((/** @type {any} */ p) => p.id === v.id) || {};
    const s = life(world, pid);
    s.rlcCore = s.rlcCore || { v: 1, settings: {}, plugins: {} };
    s.rlcCore.plugins = s.rlcCore.plugins || {};
    const club = W.byId(world.teams, me.teamId) || {};
    s.rlcCore.plugins.together = { v: 1, data: { role: "member", link: v.id, host: peer.name || "", keep: { rev: Number(meta.rev) || 0, sign: String(meta.sign || ""), pid }, book: world.book || null, fresh: true } };
    const make = ctx.game.get("main", "makeSaveId");
    const write = ctx.game.get("main", "writeSave");
    if (typeof write !== "function") return v.resolve({ ok: false, error: "save" });
    const name = `${club.name || "BoostHub"} (${peer.name || "Co-op"})`;
    const saveId = safe("a name for the save", () => make(name), null) || `together-${v.id.slice(0, 8)}`;
    write(saveId, { name, state: s });
    if (ctx.data) {
      const d = ctx.data.get();
      d.lives = { ...(d.lives || {}), [v.id]: { save: saveId, club: club.name || "", date: world.currentDate } };
      ctx.data.saveNow();
    }
    log.info(`a career together: ${me.name} joins ${peer.name || v.id} at ${club.name} (${world.currentDate}, save ${saveId})`);
    v.resolve({ ok: true, save: saveId, club: club.name, date: world.currentDate });
  }

  /** a life that begins in this world today */
  function life(/** @type {any} */ world, /** @type {number} */ pid) {
    const s = { schemaVersion: world.schema || 0, mode: "player", inbox: [], trust: 50, wallet: { balance: 0 }, chats: [], dms: [], offersIn: [], offersOut: [], pendingDeals: [], pendingReplies: [], honours: [], negotiations: {}, ledger: [] };
    const now = ctx.game.get("league", "SCHEMA_VERSION");
    if (!s.schemaVersion) s.schemaVersion = Number(now) || 46;
    W.settle(s, world, pid, { mine: false });
    safe("a new life", () => league.migrateState(s, rand, null));
    W.settle(s, world, pid, { mine: false });
    return s;
  }

  /** a match I just played in my own Rocket League (or let the game play): the world hears of it */
  function tellPlayed() {
    const s = state();
    if (!member || !member.world || !isPlayer(s) || s.pendingMatch != null) return;
    const team = Number(s.userTeamId);
    for (const f of s.fixtures || []) {
      if (!f || !f.played || f.date !== s.currentDate || (f.homeId !== team && f.awayId !== team) || !M.ours(f) || member.played.has(f.id) || !M.sides(s, f, new Map([[Number(s.userPlayerId), { pid: Number(s.userPlayerId), online: true }]])).length) continue;
      const w = W.byId(member.world.fixtures, f.id);
      if (!w || w.played) continue;
      member.report(f);
      const box = store.get(s);
      box.keep = member.keep();
      log.info(`my match ${f.id} is on its way into ${box.host || "the host"}'s career`);
    }
  }

  /** what passed, for the member's screen */
  let lastNews = /** @type {any} */ (null);
  function news(/** @type {any} */ r) {
    if (!r || !(r.days || r.season || (r.matches || []).length)) return; // nothing to tell (and not to forget what there was)
    const won = (r.matches || []).filter((/** @type {any} */ m) => m.won).length;
    lastNews = { at: Date.now(), days: r.days, season: r.season, won, lost: (r.matches || []).length - won, club: (W.byId(state().teams, state().userTeamId) || {}).name || "", matches: (r.matches || []).slice(-3).map((/** @type {any} */ m) => ({ id: m.fixture.id, us: m.us, them: m.them, won: m.won, you: m.you })) };
  }

  // ------------------------------------------------------------------ the club: training and locker room

  /** @type {Map<number, any>} club id -> the session of today */ const sessions = new Map();
  /** @type {Map<number, any>} club id -> the open locker room */ const rooms = new Map();
  /** matches whose locker room was open already */ const seen = new Set();

  /** the players of this career somebody plays, by club: the host's and every member's */
  const humans = () => {
    const s = state();
    /** @type {Map<number, { id: string|null, pid: number, online: boolean }>} */ const m = new Map();
    if (!s) return m;
    m.set(Number(s.userPlayerId), { id: null, pid: Number(s.userPlayerId), online: true });
    if (host) for (const p of host.people.values()) m.set(p.pid, { id: p.id, pid: p.pid, online: !!p.online });
    return m;
  };
  const teamOfPlayer = (/** @type {number} */ pid) => Number((W.byId((state() || {}).players, pid) || {}).teamId);

  /** the club's part of what somebody sees */
  function clubOf(/** @type {number} */ pid) {
    const team = teamOfPlayer(pid);
    const t = sessions.get(team) || null;
    const k = rooms.get(team) || null;
    const now = Date.now();
    return { plans: safe("the club's plans", () => plansOf(pid), null), training: t ? { ...t, left: t.phase === "call" ? Math.max(0, t.until - now) : null, sum: C.total(t) } : null, locker: k ? { ...k, left: Math.max(0, k.until - now) } : null, trained: (bookOf(state()).trained || {})[team] || null };
  }

  /** what somebody does in the club; who: a member, null for the host's own user @returns {any} */
  function doing(/** @type {any} */ who, /** @type {any} */ b) {
    const s = state();
    if (!host || !isPlayer(s) || !b || typeof b !== "object") return { ok: false };
    const pid = who ? who.pid : Number(s.userPlayerId);
    const team = teamOfPlayer(pid);
    const bk = bookOf(s);
    const t = sessions.get(team);
    const k = rooms.get(team);
    let ok = true;
    if (b.what === "call") {
      if ((bk.trained || {})[team] === s.currentDate || (t && t.date === s.currentDate)) return { ok: false, why: "today" };
      const all = humans();
      const club = [...all.values()].filter((h) => h.online && teamOfPlayer(h.pid) === team).map((h) => h.pid);
      const squad = C.comes((W.byId(s.teams, team).playerIds || []).map((/** @type {number} */ id) => W.byId(s.players, id)), new Set(all.keys()));
      const n = C.call({ by: pid, team, date: s.currentDate, focus: String(b.focus || ""), people: club, squad, now: Date.now() });
      sessions.set(team, n);
      if (club.length === 1) C.start(n, Date.now());
    } else if (b.what === "come" && t) {
      // somebody who came online after the call
      if (t.phase !== "done" && !t.asked.includes(pid)) t.asked.push(pid);
      if (C.answer(t, pid, b.yes === true) && t.phase === "call") C.start(t, Date.now());
    } else if (b.what === "add" && t) {
      if (C.add(t, pid, Math.min(120, Number(b.n) || 0))) endTraining(team);
    } else if (b.what === "pitch" && t) return pitch(t, pid, team);
    else if (b.what === "end" && t && t.phase === "on" && (t.by === pid || t.in.length === 1)) endTraining(team);
    else if (b.what === "vote" && k) {
      if (C.vote(k, pid, Number(b.pid))) emptyRoom(team);
    } else if (b.what === "cheer" && k) ok = C.cheer(k, pid, Number(b.pid), String(b.kind || ""));
    else if (b.what === "leave" && k) {
      k.gone = [...new Set([...(k.gone || []), pid])];
      if (k.asked.every((/** @type {number} */ id) => k.gone.includes(id) || k.votes[id] != null)) emptyRoom(team);
    } else if (PLANNING.has(b.what)) return planning(pid, team, b);
    else return { ok: false };
    host.share();
    push();
    return { ok };
  }

  // ------------------------------------------------------------------ what they decide together (plans.js)

  const PLANNING = new Set(["plan", "goal", "camp", "chip", "campno", "campoff", "follow"]);
  const L = (/** @type {string} */ de, /** @type {string} */ en) => ({ de, en });
  /** the club's next match, when it is close enough to talk about */
  function nextOf(/** @type {any} */ s, /** @type {number} */ team) {
    const until = String(league.addDays(s.currentDate, 3));
    return (s.fixtures || []).filter((/** @type {any} */ f) => f && !f.played && M.ofClubs(f) && (f.homeId === team || f.awayId === team) && f.date >= s.currentDate && f.date <= until).sort((/** @type {any} */ a, /** @type {any} */ b) => String(a.date).localeCompare(String(b.date)))[0] || null;
  }
  const mates = (/** @type {number} */ team) => [...humans().values()].filter((h) => h.online && teamOfPlayer(h.pid) === team).map((h) => Number(h.pid));
  /** something worth a word on every screen: { id, kind, ... }, by club */
  /** @type {Map<number, any>} */ const moments = new Map();
  const moment = (/** @type {number} */ team, /** @type {any} */ m) => moments.set(team, { ...m, id: `${Date.now().toString(36)}${moments.size}`, until: Date.now() + 25000 });

  /** the club's plans, as one of its people sees them */
  function plansOf(/** @type {number} */ pid) {
    const s = state();
    const bk = bookOf(s);
    const team = teamOfPlayer(pid);
    const f = nextOf(s, team);
    const m = f && P.meetingOf(bk, f.id, team);
    const opp = f ? (f.homeId === team ? f.awayId : f.homeId) : 0;
    const c = P.campOf(bk, team);
    const now = moments.get(team);
    return {
      meeting: f ? { id: f.id, opp, date: f.date, habit: P.habitOf(opp, s.season), votes: m ? m.votes : {}, order: m ? m.order : [], plan: m ? m.plan : null } : null,
      goal: P.goalOf(bk, team) || { options: P.options(bk, team), votes: {}, order: [], at: 0 },
      camp: c && (c.phase !== "done" || String(league.addDays(c.until, P.CAMP_AFTER)) >= s.currentDate) ? c : null,
      rest: c && c.phase === "done" ? String(league.addDays(c.until, P.CAMP_REST)) : "",
      follow: P.followOf(bk, pid, teamOfPlayer, s.currentDate),
      moment: now && now.until > Date.now() ? now : null,
    };
  }

  /** the host: somebody of a club says something about its plans @returns {any} */
  function planning(/** @type {number} */ pid, /** @type {number} */ team, /** @type {any} */ b) {
    const s = state();
    const bk = bookOf(s);
    const c = P.campOf(bk, team);
    /** @type {any} */ let r = { ok: true };
    if (b.what === "plan") {
      const f = nextOf(s, team);
      if (!f || Number(b.id) !== Number(f.id) || s.pendingMatch === f.id) return { ok: false, why: "late" };
      if (!P.propose(bk, { id: f.id, team, opp: f.homeId === team ? f.awayId : f.homeId, season: s.season, date: f.date }, pid, String(b.plan))) return { ok: false };
    } else if (b.what === "goal") {
      const g = P.aim(bk, team, pid, String(b.kind), mates(team), s.currentDate);
      if (!g) return { ok: false };
      if (g.kind) moment(team, { kind: "aim", goal: g.kind, n: g.n });
    } else if (b.what === "camp") {
      const why = P.campBlock(bk, team, String(b.kind), s.currentDate, (s.fixtures || []).filter((/** @type {any} */ f) => f && !f.played && M.ofClubs(f) && (f.homeId === team || f.awayId === team)).map((/** @type {any} */ f) => f.date));
      if (why) return { ok: false, why };
      const n = P.planCamp(bk, { team, kind: String(b.kind), by: pid, wage: Number((W.byId(s.players, pid) || {}).wage) || 0, people: mates(team), date: s.currentDate });
      offToCamp(n);
    } else if (b.what === "chip") {
      if (!c || !P.chip(c, pid, Number(b.n) || c.part)) return { ok: false };
      offToCamp(c);
    } else if (b.what === "campno") {
      if (!c || c.phase !== "ask" || c.paid[pid]) return { ok: false };
      if (!c.no.includes(pid)) c.no.push(pid);
    } else if (b.what === "campoff") {
      if (!c || c.phase !== "ask" || c.by !== pid) return { ok: false };
      c.phase = "off";
      logCamp(bk, c);
    } else if (b.what === "follow") {
      const f = P.followOf(bk, pid, teamOfPlayer, s.currentDate);
      if (!f) return { ok: false };
      if (b.yes === true) {
        const club = W.byId(s.teams, f.to);
        if (!club || (club.playerIds || []).length >= 7) return { ok: false, why: "full" };
        r = move(s, pid, f.to);
        if (!r.ok) return r;
        teamsWere.set(pid, f.to);
        moment(f.to, { kind: "came", pid, by: f.by });
        log.info(`${nameOf(pid)} follows ${nameOf(f.by)} to ${club.name}`);
      }
      P.answered(bk, pid);
      open.at = 0;
    }
    if (b.what !== "plan") ctx.game.save();
    changed();
    host.share();
    push();
    return r;
  }
  function offToCamp(/** @type {any} */ c) {
    const s = state();
    if (!P.leaveFor(c, s.currentDate, (d, n) => String(league.addDays(d, n)))) return;
    logCamp(bookOf(s), c);
    moment(c.team, { kind: "camp", camp: c.kind });
    log.info(`camp "${c.kind}" of ${(W.byId(s.teams, c.team) || {}).name}: until ${c.until}, paid by ${Object.keys(c.paid).map((id) => nameOf(Number(id))).join(", ")}`);
  }
  /** what became of the last camps: whoever was away gets their money back, or their training, when they come again */
  function logCamp(/** @type {any} */ bk, /** @type {any} */ c) {
    bk.campLog = bk.campLog || {};
    bk.campLog[c.id] = { phase: c.phase, kind: c.kind, paid: { ...c.paid }, no: c.no.slice(), asked: c.asked.slice() };
    for (const k of Object.keys(bk.campLog).slice(0, -30)) delete bk.campLog[k];
  }

  /** the club has reached something, or two of its people have */
  function reached(/** @type {number} */ team, /** @type {any} */ g) {
    if (!g) return;
    const s = state();
    const bk = bookOf(s);
    const club = W.byId(s.teams, team) || {};
    const who = g.order.map(Number);
    C.closerAll(bk, who, 6);
    C.tell(bk, { date: s.currentDate, kind: "goal", who, team, data: { goal: g.kind, n: g.n } });
    moment(team, { kind: "goal", goal: g.kind, n: g.n });
    log.info(`${club.name} reached its goal: ${g.kind} ${g.n}`);
  }
  function miles(/** @type {number} */ team, /** @type {{ a: number, b: number, what: string, n: number }[]} */ list) {
    const s = state();
    const bk = bookOf(s);
    const club = W.byId(s.teams, team) || {};
    for (const x of list) {
      C.tell(bk, { date: s.currentDate, kind: "mile", who: [x.a, x.b], team, data: { what: x.what, n: x.n } });
      moment(team, { kind: "mile", ...x });
      if (x.n < 10) continue;
      const v = { a: nameOf(x.a), b: nameOf(x.b), n: x.n, club: club.name || "" };
      safe("the news of two people", () => ctx.career.news({
        headline: ctx.t(x.what === "wins" ? L("{a} und {b}: {n} Siege zusammen", "{a} and {b}: {n} wins together") : L("{a} und {b}: {n} Matches Seite an Seite", "{a} and {b}: {n} matches side by side"), v),
        body: ctx.t(L("Bei {club} kennt man die zwei nur im Doppelpack.", "At {club} the two of them only come as a pair."), v),
        category: "club", teamId: team, playerId: x.a,
      }, s));
      safe("a post about two people", () => {
        const p = W.byId(s.players, x.a);
        if (p) ctx.career.post({ kind: "player", authorId: p.id, name: p.name, handle: String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, ""), club: club.name || "", followers: p.followers || 0, text: ctx.t(x.what === "wins" ? L("{n} Siege mit {b}. Danke, Partner.", "{n} wins with {b}. Thanks, partner.") : L("{n} Matches mit {b}. Und kein Ende in Sicht.", "{n} matches with {b}. No end in sight."), v) }, s);
      });
    }
  }

  /** who was at which club the last time: a move of one is a question for the others */
  /** @type {Map<number, number>} */ const teamsWere = new Map();
  function movers() {
    const s = state();
    const bk = bookOf(s);
    const all = [...humans().keys()].map(Number);
    let asked = false;
    for (const pid of all) {
      const to = teamOfPlayer(pid);
      const from = teamsWere.get(pid);
      teamsWere.set(pid, to);
      if (from == null || !to || from === to) continue;
      // only from a club they have lived at: choosing the first club is no farewell
      const c = (bk.count || {})[pid];
      if (!c || !(c[0] || c[2])) continue;
      const left = all.filter((id) => id !== pid && teamOfPlayer(id) === from);
      if (!left.length) continue;
      P.moved(bk, pid, from, to, left, s.currentDate);
      asked = true;
      log.info(`${nameOf(pid)} left for ${(W.byId(s.teams, to) || {}).name}: ${left.map(nameOf).join(", ")} may come along`);
    }
    if (asked) ctx.game.save(), changed();
  }

  /** a day of the camps, and of what was planned @param {any} s */
  function campDays(s) {
    const bk = bookOf(s);
    for (const c of Object.values(bk.camps || {})) {
      const club = W.byId(s.teams, c.team);
      if (!club || (c.phase !== "ask" && c.phase !== "on")) continue;
      const squad = (club.playerIds || []).map(Number).filter((/** @type {number} */ id) => !c.no.includes(id));
      if (c.phase === "on") P.campBond(bk, c, squad);
      const r = P.campDay(c, s.currentDate);
      if (!r) continue;
      logCamp(bk, c);
      if (r === "off") moment(c.team, { kind: "campoff" });
      else {
        C.tell(bk, { date: s.currentDate, kind: "camp", who: squad, team: c.team, data: { camp: c.kind } });
        moment(c.team, { kind: "camped", camp: c.kind });
      }
    }
  }

  /** what I see of my club's plans: the host's word, else what my book says */
  const myPlans = () => (host ? plansOf(Number(state().userPlayerId)) : (member && member.shared && member.shared.plans) || safe("my club's plans", () => plansOf(Number(state().userPlayerId)), null));

  /** my own part of it, on my own hub, once: the prize of a goal, my share of a camp and what it gave me */
  function mySide() {
    const s = state();
    if (!isPlayer(s) || s.pendingMatch != null || !store.has(s)) return;
    const me = W.byId(s.players, s.userPlayerId);
    const v = myPlans();
    if (!me || !v) return;
    const box = store.get(s);
    box.got = box.got || [];
    box.paid = box.paid || {};
    let did = false;
    const g = v.goal;
    if (g && g.done && g.votes[me.id] != null && !box.got.includes(g.id)) {
      box.got.push(g.id);
      const p = P.prize(g, me.wage);
      ctx.career.money(p.money, ctx.t(L("Prämie: Ziel erreicht", "Bonus: goal reached")), s);
      const fans = Math.round((Number(me.followers) || 0) * p.fans) + 100;
      me.followers = (Number(me.followers) || 0) + fans;
      ctx.ui.push("prize", { money: p.money, fans });
      did = true;
    }
    const logs = { ...(bookOf(s).campLog || {}) };
    if (v.camp) logs[v.camp.id] = v.camp;
    for (const [id, c] of Object.entries(logs)) {
      const gave = Number((c.paid || {})[me.id]) || 0;
      const had = Number(box.paid[id]) || 0;
      if (c.phase === "off") {
        if (had > 0) ctx.career.money(had, ctx.t(L("Trainingslager abgesagt", "Training camp called off")), s), (box.paid[id] = 0), (did = true);
      } else if (gave > had) {
        const n = gave - had;
        // it was looked at before it was promised; should the money be gone meanwhile, what is there goes
        if (!ctx.career.money(-n, ctx.t(L("Trainingslager", "Training camp")), s)) ctx.career.money(-Math.floor(Number((s.wallet || {}).balance) || 0), ctx.t(L("Trainingslager", "Training camp")), s);
        box.paid[id] = gave;
        did = true;
      }
      if (c.phase === "done" && (c.asked || []).map(Number).includes(Number(me.id)) && !(c.no || []).map(Number).includes(Number(me.id)) && !box.got.includes(id)) {
        box.got.push(id);
        ctx.career.train(P.CAMPS[c.kind].xp, "a training camp with the squad");
        ctx.ui.push("trained", { xp: P.CAMPS[c.kind].xp, share: 1 });
        did = true;
      }
    }
    if (box.got.length > 60) box.got = box.got.slice(-60);
    for (const k of Object.keys(box.paid).slice(0, -30)) delete box.paid[k];
    if (did) ctx.game.save(), push();
  }

  /** the plan for today's match and the last camp, for a player's rating: looked up once a second at most */
  let worth = { at: 0, key: "", teams: /** @type {Map<number, number>} */ (new Map()) };
  function planWorth(/** @type {any} */ s, /** @type {any} */ bk, /** @type {number} */ team) {
    const key = `${s.currentDate} ${s.pendingMatch}`;
    if (worth.key !== key || Date.now() - worth.at > 1000) {
      worth = { at: Date.now(), key, teams: new Map() };
      const live = member && member.shared && member.shared.plans && member.shared.plans.meeting;
      const meetings = Object.values(bk.plans || {}).filter((/** @type {any} */ m) => m.date === s.currentDate);
      // what was agreed a moment ago is not in my copy of the book yet
      if (live && live.plan && live.date === s.currentDate) meetings.push({ ...live, team: Number(s.userTeamId), season: s.season });
      for (const m of meetings) {
        const f = W.byId(s.fixtures, m.id);
        if (f && !f.played) worth.teams.set(Number(m.team), P.planRating(m));
      }
      for (const c of Object.values(bk.camps || {})) {
        const n = P.campRating(c, s.currentDate);
        if (n) worth.teams.set(Number(c.team), (worth.teams.get(Number(c.team)) || 0) + n);
      }
    }
    return worth.teams.get(Number(team)) || 0;
  }

  /** the session's match in Rocket League: { id, team, people: pid by pairing } */
  /** @type {any} */ let onPitch = null;
  /**
   * The squad plays against itself: everybody who came, the club's others as bots with their own strength. It runs in
   * the career host's Rocket League, like the club's matches, so only for the host's club.
   */
  function pitch(/** @type {any} */ t, /** @type {number} */ pid, /** @type {number} */ team) {
    const s = state();
    const c = coop();
    const me = Number(s.userPlayerId);
    if (!c || !c.startMatch || !host || onPitch || t.phase !== "on" || !t.in.includes(pid) || !t.in.includes(me) || s.pendingMatch != null) return { ok: false, why: "pitch" };
    const friends = [...host.people.values()].filter((p) => p.online && t.in.includes(p.pid));
    if (!friends.length) return { ok: false, why: "alone" };
    const x = C.sides([me, ...friends.map((f) => f.pid)], t.squad);
    const make = ctx.game.get("main", "botCarFor");
    if (!x || typeof make !== "function") return { ok: false, why: "pitch" };
    const club = W.byId(s.teams, team);
    const diff = { ...league.difficultyOf(s), botSystem: league.botSystemOf(s).id, rlcCoop: true };
    const cars = safe("the squad's cars", () => [...x.blue.map((id) => [id, 0]), ...x.orange.map((id) => [id, 1])].filter(([id]) => t.squad.includes(id)).map(([id, side], i) => make(W.byId(s.players, id), side, 0, club, side === 0, diff, i, 0)).filter(Boolean), null);
    if (!cars) return { ok: false, why: "pitch" };
    const list = friends.filter((f) => x.blue.includes(f.pid) || x.orange.includes(f.pid));
    const run = (onPitch = { id: `t${Date.now() % 1e8}`, team, people: new Map(list.map((f) => [f.id, f.pid])), orange: x.orange });
    const label = ctx.t({ de: "Teamtraining", en: "Team training" });
    log.info(`training on the pitch: ${x.mode}v${x.mode} with ${list.map((f) => f.name).join(", ")}`);
    Promise.resolve(c.startMatch({ id: run.id, mode: x.mode, friends: list.map((f) => ({ id: f.id, name: f.name, team: x.orange.includes(f.pid) ? 1 : 0 })), cars: cars.map((/** @type {any} */ q) => ({ ...q, name: String(q.name || "Bot").slice(0, 32) })), blueName: ctx.t({ de: "Blau", en: "Blue" }), orangeName: "Orange", seconds: 180, pids: cars.map((/** @type {any} */ q) => Number(q.pid)).filter((/** @type {number} */ n) => n > 0), kind: "career", label })).then(
      (/** @type {any} */ r) => {
        if (r && r.ok) return;
        if (onPitch === run) onPitch = null;
        log.warn(`training on the pitch did not start: ${(r && r.why) || "?"}`);
        ctx.ui.push("pitch", { ok: false });
      },
      (/** @type {any} */ e) => (log.error("training on the pitch:", e), onPitch === run && (onPitch = null))
    );
    return { ok: true };
  }
  ctx.events.on("coop:result", (/** @type {any} */ ev) => safe("the training match", () => {
    const run = onPitch;
    if (!run || !ev || ev.match !== run.id) return;
    onPitch = null;
    const t = sessions.get(run.team);
    if (!t || t.phase !== "on") return;
    const blue = Number((ev.score || [])[0]) > Number((ev.score || [])[1]);
    C.add(t, Number(state().userPlayerId), C.worth(ev.me || {}, run.orange.includes(Number(state().userPlayerId)) ? !blue : blue));
    for (const [id, pid] of run.people) C.add(t, pid, C.worth((ev.friends || {})[id] || {}, run.orange.includes(pid) ? !blue : blue));
    endTraining(run.team);
  }));
  ctx.events.on("coop:failed", (/** @type {any} */ ev) => {
    if (onPitch && ev && ev.match === onPitch.id) (onPitch = null), ctx.ui.push("pitch", { ok: false });
  });

  function endTraining(/** @type {number} */ team) {
    const s = state();
    const t = sessions.get(team);
    if (!t || t.phase !== "on") return;
    const r = C.finish(bookOf(s), t);
    if (r.share >= 0.25) {
      P.trained(bookOf(s), t.in.map(Number));
      reached(team, P.count(bookOf(s), team, { trained: true }, s.currentDate));
    }
    if (t.in.includes(Number(s.userPlayerId))) reward(t);
    log.info(`training of ${(W.byId(s.teams, team) || {}).name}: ${t.in.length} with ${t.squad.length} of the squad, ${Math.round(r.share * 100)} %, ${r.xp} XP on top`);
    ctx.game.save();
    changed();
  }
  /** the extra of a session, on my own player: every hub gives it to its own user, once */
  let rewarded = "";
  function reward(/** @type {any} */ t) {
    if (!t || !t.result || rewarded === t.id) return;
    rewarded = t.id;
    if (t.result.xp > 0) ctx.career.train(t.result.xp, "training with the squad");
    ctx.ui.push("trained", { xp: t.result.xp, share: t.result.share });
  }

  /** matches that were just played by somebody of us: their locker room opens */
  function lockers() {
    const s = state();
    const all = humans();
    for (const f of (s.fixtures || []).slice(-400)) {
      if (!f || !f.played || seen.has(f.id) || f.date !== s.currentDate) continue;
      seen.add(f.id);
      for (const team of [f.homeId, f.awayId]) {
        const line = W.lineOf(f, team);
        const us = line.filter((id) => all.has(id));
        if (!us.length || line.length < 2) continue; // a cup of one has no locker room
        const k = C.locker(f, team, { people: us.filter((id) => /** @type {any} */ (all.get(id)).online), now: Date.now(), name: nameOf });
        const m = P.meetingOf(bookOf(s), f.id, team);
        if (m && m.plan) k.plan = { plan: m.plan, them: P.playsOf(m.opp, m.season, m.id), fits: P.fits(m), united: P.united(m) };
        if (rooms.has(team)) emptyRoom(team);
        rooms.set(team, k);
      }
    }
    if (host) host.share();
  }
  function emptyRoom(/** @type {number} */ team) {
    const k = rooms.get(team);
    if (!k || k.closed) return;
    k.closed = true;
    C.leave(bookOf(state()), k);
    safe("what a match counts for", () => {
      miles(team, P.played(bookOf(state()), k, new Set([...humans().keys()].map(Number))));
      reached(team, P.count(bookOf(state()), team, { won: k.won }, state().currentDate));
    });
    k.until = Date.now() + 9000; // the player of the match is shown for a moment
    ctx.game.save();
    changed();
  }

  // ------------------------------------------------------------------ the game

  ctx.events.on("game:career-loaded", (/** @type {any} */ e) => safe("a career opened", () => {
    close();
    run++;
    const s = e.state;
    if (!isPlayer(s) || !active()) return;
    for (const f of s.fixtures || []) if (f && f.played) seen.add(f.id);
    if (store.has(s) && store.get(s).role === "member") openMember(s);
    else if (!onRoad(s)) openHost(s);
    push();
  }));
  ctx.events.on("game:career-closed", () => safe("the career closed", () => close()));
  function close() {
    if (host) for (const p of host.people.values()) if (p.online) tell(p.id, "s:bye", {});
    if (member && memberLink) tell(memberLink, "w:bye", {});
    if (host) host.stop();
    host = null;
    member = null;
    memberLink = "";
    lastNews = null;
    meDone = ""; // whoever comes back has the day before them again, as the host sees it
    introduced.clear();
    clearTimeout(talkSave);
    talkSave = null;
    pace.clear();
    heard.clear();
    readyFor.clear();
    open = { at: 0, pids: new Set() };
    seats = "";
    onPitch = null;
    sessions.clear();
    moments.clear();
    teamsWere.clear();
    worth = { at: 0, key: "", teams: new Map() };
    rooms.clear();
    seen.clear();
    for (const p of parcels.values()) p.stop();
    parcels.clear();
    push();
  }

  ctx.events.on("game:day-advanced", (/** @type {any} */ e) => {
    if (living || !host) return;
    safe("a day passed", () => {
      const s = e.state;
      const bk = bookOf(s);
      if (bk.day !== s.currentDate) {
        bk.day = s.currentDate;
        C.fade(bk, (a, b) => teamOfPlayer(a) === teamOfPlayer(b));
        safe("the camps", () => campDays(s));
        for (const [team, t] of sessions) if (t.date !== s.currentDate) sessions.delete(team);
      }
      changed();
    });
  });
  ctx.events.on("game:match-finished", () => (changed(), member && setTimeout(() => safe("my match", () => (tellPlayed(), member && member.late && lateWorld())), 300)));
  /** the world that came during my match */
  function lateWorld() {
    if (!member || !member.late || !isPlayer(state()) || state().pendingMatch != null) return;
    tellPlayed();
    living = true;
    try {
      member.live();
    } finally {
      living = false;
    }
  }

  // After a series the game itself runs up to 14 days ahead, to offer the next one of the same event at once. That is
  // nobody's "I am done": taken as one it ended the day for two people while a result was still on its way.
  let looking = 0;
  for (const name of ["nextUserSeries", "nextUserCupSeries", "nextUserDuelSeries"])
    if (ctx.hooks.has(`league:${name}`))
      ctx.hooks.around(`league:${name}`, (/** @type {Function} */ next, /** @type {any[]} */ ...args) => {
        looking++;
        try {
          return next(...args);
        } finally {
          looking--;
        }
      }, { priority: 1200 });

  // everybody has the same calendar: a press on "the day" says "I am done", and it passes when everybody is
  if (ctx.hooks.has("league:advance")) {
    ctx.hooks.around("league:advance", (/** @type {Function} */ next, /** @type {any[]} */ ...args) => {
      if (living || !isPlayer(args[0])) return next(...args);
      if (looking && (member || (host && [...host.people.values()].some((p) => p.online)))) {
        // the rest of today belongs to it (the next round of the bracket), another day does not
        const f = host ? safe("the rest of the day", () => league.processDueFixtures(args[0], rand) || league.settleToday(args[0], rand), null) : null;
        return f ? { stopped: "matchday", fixtureId: f.id } : { stopped: "together" };
      }
      // my own match of today comes first: the game says so itself
      const today = member || host ? safe("my match today", () => mine(), null) : null;
      if (today && !today.theirs) return next(...args);
      if (member) {
        tellPlayed(); // before the "done": the day waits for the result
        member.done(true);
        meDone = String(args[0].currentDate);
        push();
        return { stopped: "together" };
      }
      if (!host || ![...host.people.values()].some((p) => p.online)) {
        if (host && host.people.size) log.info(`the day passes on its own (${args[0].currentDate}): nobody else is here`);
        return next(...args);
      }
      // everybody is done: what was not played is played by the world
      const over = () => {
        pass = 0;
        waived = true;
        try {
          return next(...args);
        } finally {
          waived = false;
          open.at = 0;
        }
      };
      if (Date.now() < pass) return over();
      log.info(`the day is over for the host (${args[0].currentDate})`);
      host.done(null, true);
      if (Date.now() < pass) return over();
      return { stopped: "together" };
    }, { priority: 1200 });
  } else log.warn("league:advance not found: the calendar cannot be shared");

  /** the date the member said "done" for */
  let meDone = "";

  // what somebody trains counts for the squad's session
  if (ctx.hooks.has("league:grantXp"))
    ctx.hooks.after("league:grantXp", (/** @type {any} */ _r, /** @type {any[]} */ args) => {
      if (living || !(Number(args[1]) > 0)) return;
      act({ what: "add", n: Math.round(Number(args[1])) });
    });

  // two who know each other play better side by side
  ctx.career.modify("rating", (/** @type {any} */ p, /** @type {any} */ s) => {
    if (!p || !isPlayer(s) || !store.has(s)) return 0;
    const box = store.get(s);
    if (!box.book) return 0;
    const plan = safe("the plan's worth", () => planWorth(s, box.book, p.teamId), 0);
    if (!Object.keys(box.book.bonds || {}).length) return plan;
    const t = W.byId(s.teams, p.teamId);
    return plan + (!t ? 0 : C.bondRating(box.book, p.id, t.lineup && t.lineup.length ? t.lineup : (t.playerIds || []).slice(0, 3)));
  }, "Together: they know each other, the plan, the camp");

  /** I do something in the club: here when it is my career, else at the host's */
  function act(/** @type {any} */ b) {
    if (b && (b.what === "camp" || b.what === "chip")) {
      const s = state();
      const v = isPlayer(s) ? myPlans() : null;
      const me = v && W.byId(s.players, s.userPlayerId);
      if (!me) return { ok: false };
      const here = Math.max(1, [...folk().values()].filter((h) => h.online && teamOfPlayer(h.pid) === Number(s.userTeamId)).length);
      const need = b.what === "camp" ? (P.CAMPS[b.kind] ? Math.ceil(P.costOf(b.kind, me.wage) / here) : 0) : v.camp ? Math.min(P.openOf(v.camp), Number(b.n) || v.camp.part) : 0;
      if (!need || (Number((s.wallet || {}).balance) || 0) < need) return { ok: false, why: "money", need };
    }
    if (host) return doing(null, b);
    if (member && memberLink) {
      if (!member.shared) return { ok: false, why: "host" };
      tell(memberLink, "c:do", b);
      return { ok: true };
    }
    return { ok: false };
  }

  // ------------------------------------------------------------------ messages between the people (talk.js)

  const talkOf = (/** @type {any} */ s) => {
    const box = store.get(s);
    if (!box.talk || !box.talk.chats) box.talk = TALK.book();
    return box.talk;
  };
  const crowd = () => [...folk().values()].map((h) => ({ pid: Number(h.pid), team: teamOfPlayer(h.pid) }));
  /** @type {Map<number, number[]>} */ const pace = new Map();
  let talkSave = /** @type {any} */ (null);
  /** soon into the save, once for several */
  function keepTalk() {
    if (talkSave) return;
    talkSave = setTimeout(() => {
      talkSave = null;
      if (isPlayer(state()) && (host || member) && !ctx.game.matchRunning()) safe("the messages", () => ctx.game.save());
    }, 4000);
  }
  /** I write: to a player's human ("to": their player) or to my club ("club") */
  function say(/** @type {any} */ q) {
    const s = state();
    const text = TALK.clean(q && q.text);
    if (!isPlayer(s) || (!host && !member) || !text) return { ok: false };
    const me = Number(s.userPlayerId);
    const to = q.to === "club" ? "club" : Number(q.to);
    if (!TALK.targets(to, me, crowd()).length) return { ok: false, why: "gone" };
    const b = talkOf(s);
    const m = { id: `${me}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, to, text };
    TALK.add(b, TALK.keyOf(to, teamOfPlayer(me)), { id: m.id, by: "me", from: me, name: nameOf(me), text, at: Date.now(), date: s.currentDate });
    if (host) route(me, m);
    else {
      b.out.push(m);
      if (b.out.length > TALK.WAIT) b.out.shift();
      if (member.shared) tell(memberLink, "c:say", m);
    }
    keepTalk();
    push();
    return { ok: true };
  }
  /** the host: a message to those it is for */
  function route(/** @type {number} */ from, /** @type {any} */ m) {
    const s = state();
    const b = talkOf(s);
    const team = teamOfPlayer(from);
    const x = { id: String(m.id), from, name: nameOf(from), club: m.to === "club" ? team : 0, text: TALK.clean(m.text), date: s.currentDate };
    for (const pid of TALK.targets(m.to, from, crowd())) {
      if (pid === Number(s.userPlayerId)) {
        hear(x);
        continue;
      }
      TALK.keep(b, pid, x);
      const p = [...host.people.values()].find((h) => Number(h.pid) === pid);
      if (p && p.online) tell(p.id, "s:say", x);
    }
    keepTalk();
  }
  /** one for me */
  function hear(/** @type {any} */ x) {
    const s = state();
    const text = TALK.clean(x && x.text);
    if (!x || !text || !Number(x.from)) return;
    const key = x.club ? `club:${Number(x.club)}` : `p${Number(x.from)}`;
    const m = { id: String(x.id).slice(0, 40), by: "them", from: Number(x.from), name: nameOf(x.from) || TALK.clean(x.name).slice(0, 32), text, at: Date.now(), date: s.currentDate };
    if (!TALK.add(talkOf(s), key, m)) return;
    keepTalk();
    ctx.ui.push("said", { key, from: m.from, name: m.name, text, club: !!x.club });
    push();
  }
  function talkGot(/** @type {string} */ id, /** @type {string} */ type, /** @type {any} */ b) {
    if (!/^(c:say|s:say|s:got|w:got)$/.test(type)) return false;
    const s = state();
    if (!isPlayer(s) || !b || typeof b !== "object") return true;
    if (member && id === memberLink) {
      if (type === "s:got") talkOf(s).out = talkOf(s).out.filter((/** @type {any} */ m) => m.id !== b.id);
      if (type === "s:say") tell(id, "w:got", { id: b.id }), hear(b);
      return true;
    }
    const p = host && mineHere(id) ? host.people.get(id) : null;
    if (!p) return true;
    if (type === "w:got") TALK.got(talkOf(s), Number(p.pid), String(b.id));
    if (type === "c:say") {
      if (!TALK.allowed(pace, Number(p.pid), Date.now())) return true; // too many at once: it comes again, not confirmed yet
      tell(id, "s:got", { id: b.id });
      const key = String(b.id).slice(0, 40);
      if (heard.has(key)) return true;
      heard.add(key);
      if (heard.size > 500) heard.delete(heard.values().next().value);
      route(Number(p.pid), { id: key, to: b.to === "club" ? "club" : Number(b.to), text: b.text });
    }
    return true;
  }
  /** @type {Set<any>} */ const heard = new Set();
  /** what is not confirmed yet goes out again */
  function talkAgain() {
    const s = state();
    if (!store.has(s) || !store.get(s).talk) return;
    const b = talkOf(s);
    if (member && member.shared) for (const m of b.out.slice(0, 5)) tell(memberLink, "c:say", m);
    if (host) for (const p of host.people.values()) if (p.online) for (const x of (b.post[p.pid] || []).slice(0, 5)) tell(p.id, "s:say", x);
  }

  let ticks = 0;
  let lastMark = "";
  const timer = setInterval(() => safe("together", () => {
    const s = state();
    if (!isPlayer(s)) return;
    ticks++;
    // a match played or simulated says so in different ways (or not at all): the career itself does
    const mark = `${s.currentDate} ${s.pendingMatch} ${s.userTeamId} ${(s.fixtures || []).reduce((/** @type {number} */ n, /** @type {any} */ f) => n + (f && f.played ? 1 : 0), 0)}`;
    if (mark !== lastMark) {
      lastMark = mark;
      open.at = 0;
      if (host) changed();
      if (member) tellPlayed();
      push();
    }
    if (host) {
      for (const [team, t] of sessions) if (t.phase === "call" && Date.now() > t.until) C.start(t, Date.now()), host.share(), push(), team;
      for (const [team, k] of [...rooms]) if (Date.now() > k.until) k.closed ? (rooms.delete(team), host.share(), push()) : emptyRoom(team);
      movers();
      for (const [team, m] of moments) if (Date.now() > m.until) moments.delete(team), host.share();
      host.doing(now());
      host.check();
      if (ticks % 20 === 0) changed();
      if (ticks % 10 === 0) host.beat();
    }
    seat();
    if ((host || member) && ticks % 2 === 0) safe("my part", mySide);
    if (ticks % 6 === 0) talkAgain();
    if (host && ticks % 5 === 0) introduce();
    if (member) {
      if (coop() && coop().peers().some((/** @type {any} */ p) => p.id === memberLink && p.online && p.open)) member.askAgain();
      if (ticks % 3 === 0) {
        if (member.me(now()) && member.pending) store.get(state()).keep = member.keep(); // a decision outlives this window
        tellPlayed(), lateWorld(), askArt();
      }
      const c = member.shared && member.shared.club;
      if (c && c.training && c.training.phase === "done" && c.training.in.includes(member.pid) && c.training.date === s.currentDate) reward(c.training);
    }
  }), TICK_MS);
  if (timer.unref) timer.unref();

  /** what I am doing, for the others */
  function now() {
    const s = state();
    if (s && s.pendingMatch != null) return "match";
    const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    const st = bm && typeof bm.status === "function" ? safe("status", () => bm.status(), null) : null;
    if (st && st.alive && st.where === "training") return "training";
    if (st && st.alive && (st.where === "offline-match" || st.where === "online")) return "match";
    const c = host ? clubOf(Number(s.userPlayerId)) : member && member.shared && member.shared.club;
    const me = host ? Number(s.userPlayerId) : member ? member.pid : 0;
    if (c && c.training && c.training.phase === "on" && c.training.in.includes(me)) return "training";
    return "menu";
  }

  // ------------------------------------------------------------------ the window

  let pushTimer = /** @type {any} */ (null);
  function push() {
    if (pushTimer) return;
    pushTimer = setTimeout(() => {
      pushTimer = null;
      safe("the window", () => ctx.ui.push("view", view()));
    }, 120);
  }

  /** a player as a card shows them */
  const card = (/** @type {any} */ s, /** @type {number} */ id) => {
    const p = W.byId(s.players, id);
    return p ? { id: p.id, name: p.name, rating: Math.round(Number(p.rating) || 0), form: Number(p.form) || 0, morale: Math.round(Number(p.morale) || 0), nation: p.nation || "", absent: !!p.absence } : null;
  };

  function view() {
    const s = state();
    const base = { on: false, role: null, visit: visit ? { id: visit.id } : null, careers: careers(), self: coop() && coop().me ? coop().me() : null };
    if (!isPlayer(s) || (!host && !member)) return base;
    const me = Number(s.userPlayerId);
    const team = W.byId(s.teams, s.userTeamId) || {};
    const shared = host ? host.view() : member && member.shared;
    const club = host ? clubOf(me) : (shared && shared.club) || null;
    const bk = bookOf(s);
    const people = ((shared && shared.people) || []).map((/** @type {any} */ p) => ({ ...p, me: Number(p.pid) === me, team: teamOfPlayer(p.pid), club: (W.byId(s.teams, teamOfPlayer(p.pid)) || {}).name || "" }));
    // how it goes for the friends at other clubs
    const lasts = M.lastOf(s, new Set(people.filter((/** @type {any} */ p) => p.team !== s.userTeamId).map((/** @type {any} */ p) => p.team)));
    for (const p of people) if (lasts.has(p.team)) p.last = lasts.get(p.team);
    const played = new Map(people.map((/** @type {any} */ p) => [Number(p.pid), p]));
    const line = new Set((safe("line-up", () => league.sideLineup(s, null), null) || team.lineup || []).slice(0, 3).map(Number));
    const squad = (team.playerIds || []).map((/** @type {number} */ id) => card(s, id)).filter(Boolean).map((/** @type {any} */ p) => ({ ...p, me: p.id === me, starts: line.has(p.id), person: played.get(p.id) || null, bond: p.id === me ? null : C.bond(bk, me, p.id), level: p.id === me ? null : C.level(C.bond(bk, me, p.id)), duo: p.id !== me && played.has(Number(p.id)) ? P.duoOf(bk, me, p.id) : null }));
    // what runs out, as a time of this PC's clock (a member's numbers are from when the host said them)
    const since = member ? member.sharedAt : Date.now();
    const until = (/** @type {any} */ x) => (x && x.left != null ? { ...x, until: since + x.left } : x);
    return {
      ...base,
      on: true,
      run,
      role: host ? "host" : "member",
      linked: host ? true : !!(shared && coop() && coop().peers().some((/** @type {any} */ p) => p.id === memberLink && p.online)),
      host: member ? store.get(s).host : "",
      // the host is here, their world is still on its way (or newer than ours)
      coming: !!member && !!(coop() && coop().peers().some((/** @type {any} */ p) => p.id === memberLink && p.online && p.open)) && (!shared || (shared.date && shared.date !== s.currentDate)),
      me,
      date: s.currentDate,
      team: { id: team.id, name: team.name },
      together: people.length > 1,
      people,
      day: { ...until({ ...((shared && shared.day) || {}) }), mine: host ? host.mine.done : meDone === s.currentDate },
      squad,
      club: club && { ...club, training: until(club.training), locker: until(club.locker) },
      plans: safe("the plans", () => plansView(s, me), null),
      match: matchOf(s),
      starts: safe("the first club", () => starts(s), null),
      // mine and my club's: what other clubs went through is theirs
      story: bk.story.filter((/** @type {any} */ m) => m.who.includes(me) || m.team === s.userTeamId).slice(0, 40).map((/** @type {any} */ m) => ({ ...m, names: m.who.map(nameOf), teamName: (W.byId(s.teams, m.team) || {}).name || "", data: m.data && m.data.opp != null ? { ...m.data, oppName: (W.byId(s.teams, m.data.opp) || {}).name || "", potmName: m.data.potm != null ? nameOf(m.data.potm) : "" } : m.data })),
      sum: C.sum(bk, me),
      news: lastNews,
      talks: store.has(s) && store.get(s).talk ? TALK.list(store.get(s).talk).slice(0, 40) : [],
    };
  }

  /** the club's plans with names and what each thing would mean, for the pages */
  function plansView(/** @type {any} */ s, /** @type {number} */ me) {
    const v = myPlans();
    if (!v) return null;
    const wage = Number((W.byId(s.players, me) || {}).wage) || 0;
    const club = (/** @type {number} */ id) => ({ id, name: (W.byId(s.teams, id) || {}).name || "" });
    const said = (/** @type {any} */ x) => (x.order || []).map((/** @type {number} */ pid) => ({ pid: Number(pid), name: nameOf(pid), me: Number(pid) === me, what: x.votes[pid] }));
    const here = Math.max(1, [...folk().values()].filter((h) => h.online && teamOfPlayer(h.pid) === Number(s.userTeamId)).length);
    const m = v.meeting;
    const g = v.goal;
    const c = v.camp;
    const ahead = (s.fixtures || []).filter((/** @type {any} */ f) => f && !f.played && M.ofClubs(f) && (f.homeId === s.userTeamId || f.awayId === s.userTeamId)).map((/** @type {any} */ f) => f.date);
    return {
      meeting: m && { id: m.id, date: m.date, today: m.date === s.currentDate, opp: club(m.opp), habit: m.habit, best: P.against(m.habit), said: said(m), mine: m.votes[me] || null, plan: m.plan, united: P.united(m) },
      goal: g && { ...g, said: said(g), mine: g.votes[me] || null, options: (g.done ? P.options(bookOf(s), Number(s.userTeamId)) : g.options || []).map((/** @type {any} */ o) => ({ ...o, prize: P.prize({ kind: o.kind, n: o.n }, wage) })), prize: g.kind ? P.prize(g, wage) : null },
      camp: c && { ...c, open: P.openOf(c), got: P.paidOf(c), mine: Number(c.paid[me]) || 0, asked: c.asked.map((/** @type {number} */ pid) => ({ pid, name: nameOf(pid), me: pid === me, paid: Number(c.paid[pid]) || 0, no: c.no.includes(pid) })), byName: nameOf(c.by) },
      camps: Object.keys(P.CAMPS).map((kind) => ({ kind, ...P.CAMPS[kind], cost: P.costOf(kind, wage), part: Math.ceil(P.costOf(kind, wage) / here), why: P.campBlock(bookOf(s), Number(s.userTeamId), kind, s.currentDate, ahead) })),
      rest: v.rest && v.rest > s.currentDate ? v.rest : "",
      follow: v.follow && { ...v.follow, name: nameOf(v.follow.by), club: club(v.follow.to) },
      moment: v.moment && { ...v.moment, names: [v.moment.a, v.moment.b, v.moment.pid, v.moment.by].filter((x) => x != null).map(nameOf) },
      wallet: Math.floor(Number((s.wallet || {}).balance) || 0),
    };
  }

  /** the clubs somebody new can start at: the region's, with who of us plays there @returns {any[] | null} null: they have one */
  function starts(/** @type {any} */ s) {
    if (!member || !store.get(s).fresh || !member.shared) return null;
    const mine = W.byId(s.teams, s.userTeamId);
    if (!mine) return null;
    const all = [...folk().values()].filter((h) => h.pid !== Number(s.userPlayerId));
    return s.teams
      .filter((/** @type {any} */ t) => t && !t.national && Array.isArray(t.playerIds) && (mine.region == null || t.region === mine.region))
      .map((/** @type {any} */ t) => {
        const squad = t.playerIds.filter((/** @type {number} */ id) => id !== Number(s.userPlayerId)).map((/** @type {number} */ id) => W.byId(s.players, id)).filter(Boolean).sort((/** @type {any} */ a, /** @type {any} */ b) => b.rating - a.rating);
        const top = squad.slice(0, 3);
        return { id: t.id, name: t.name, here: t.id === mine.id, room: squad.length < 7, strength: top.length ? Math.round(top.reduce((/** @type {number} */ n, /** @type {any} */ p) => n + Number(p.rating), 0) / top.length) : 0, squad: squad.slice(0, 6).map((/** @type {any} */ p) => ({ id: p.id, name: p.name, rating: Math.round(p.rating) })), friends: all.filter((h) => teamOfPlayer(h.pid) === t.id).map((h) => ({ pid: h.pid, name: h.name || nameOf(h.pid) })) };
      })
      .sort((/** @type {any} */ a, /** @type {any} */ b) => Number(b.here) - Number(a.here) || b.friends.length - a.friends.length || b.strength - a.strength)
      .slice(0, 40);
  }

  /** do our two PCs reach each other? Only the one who starts a match and the others need it; what I cannot know is fine */
  function direct(/** @type {number} */ pid, /** @type {number} */ lead) {
    const s = state();
    const me = Number(s.userPlayerId);
    if (pid === me || (lead !== me && pid !== lead) || !coop()) return true;
    const p = coop().peers().find((/** @type {any} */ x) => Number(x.pid) === Number(pid)) || (member && pid === hostPid() ? coop().peers().find((/** @type {any} */ x) => x.id === memberLink) : null);
    return !p || !p.online || !!p.linked;
  }

  /** today's match, when somebody plays it with me: who starts it, who is ready */
  function matchOf(/** @type {any} */ s) {
    const m = safe("today's match", () => mine(), null);
    if (!m) return null;
    const line = safe("line-up", () => league.sideLineup(s, m.fixture), []) || [];
    const all = folk();
    const who = [m.lead, ...m.with].map((pid) => ({ pid, name: (all.get(pid) || {}).name || nameOf(pid), club: teamOfPlayer(pid), ready: readyFor.get(pid) === m.fixture.id, me: pid === Number(s.userPlayerId), direct: direct(pid, m.lead) }));
    return { id: m.fixture.id, lead: m.lead, leadName: who[0].name, mine: m.mine, theirs: m.theirs, cup: !M.ofClubs(m.fixture), who, starts: line.map(Number), bench: !line.map(Number).includes(Number(s.userPlayerId)) };
  }

  /** the careers of friends that can be joined (the main menu shows them) */
  function careers() {
    const c = coop();
    if (!c || !active()) return [];
    // open: their hub shows the career we have a player in; mine: a life of ours in it, to go on with (they need not be here)
    // old: linked, but their hub cannot do this (its own window, an older version): shown, so nobody waits for them
    return c.peers().filter((/** @type {any} */ p) => !p.mine && !p.met && !(p.road && !lifeIn(p.id))).map((/** @type {any} */ p) => ({ old: !p.together && !lifeIn(p.id), id: p.id, who: p.who || "", name: p.name, online: p.online, open: p.open && p.you !== false && p.life !== false, career: p.career, home: p.home, face: p.face, mine: lifeIn(p.id) }));
  }
  /** @returns {{ save: string, club: string, date: string } | null} our save in a friend's career, when it is still there */
  function lifeIn(/** @type {string} */ link) {
    const x = ctx.data && (ctx.data.get().lives || {})[link];
    if (!x) return null;
    const file = ctx.game.get("main", "saveFilePath");
    return typeof file !== "function" || safe("a save", () => fs.existsSync(file(x.save)), true) ? x : null;
  }

  ctx.actions.register("view", () => view(), { duringMatch: true });
  ctx.actions.register("do", (/** @type {any} */ b) => act(b || {}), { duringMatch: true });
  /** the people's pictures, by player (they change seldom and are big: asked for, not pushed) */
  ctx.actions.register("faces", () => {
    /** @type {Record<string, string>} */ const out = {};
    const c = coop();
    if (c) for (const p of c.peers()) {
      const pid = member && p.id === memberLink ? hostPid() : p.pid;
      if (pid && p.face) out[pid] = p.face;
    }
    return out;
  }, { duringMatch: true });
  /** my first club in this career: where I am, or another one (the host moves me there) */
  ctx.actions.register("begin", (/** @type {any} */ q) => {
    const s = state();
    if (!member || !isPlayer(s)) return { ok: false };
    const list = starts(s) || [];
    const to = list.find((c) => c.id === Number(q && q.team));
    if (!to || (!to.here && !to.room)) return { ok: false, error: "full" };
    store.get(s).fresh = false;
    if (!to.here) member.go(to.id);
    ctx.game.save();
    push();
    return { ok: true, club: to.name };
  });
  /**
   * On my own from here: a copy of this career that is all mine (the host stopped, or I want to know how it goes on).
   * The one together stays as it is. Everybody else in it is a player like any other then.
   */
  ctx.actions.register("alone", () => {
    const s = state();
    const make = ctx.game.get("main", "makeSaveId");
    const write = ctx.game.get("main", "writeSave");
    if (!member || !isPlayer(s) || s.pendingMatch != null || typeof make !== "function" || typeof write !== "function") return { ok: false };
    const own = structuredClone(s);
    const plugins = own.rlcCore.plugins;
    plugins.together = { v: 1, data: { role: null, link: null, host: "", keep: null, book: plugins.together.data.book, fresh: false, got: plugins.together.data.got || [], paid: plugins.together.data.paid || {} } };
    delete plugins.coop; // a career of its own, with friends of its own
    for (const p of own.players) if (p) delete p.rlcCoop;
    const name = `${(W.byId(s.teams, s.userTeamId) || {}).name || "BoostHub"} (${ctx.t({ de: "allein", en: "on my own" })})`;
    const id = make(name);
    write(id, { name, state: own, art: ctx.game.get("main", "careerArt") || undefined });
    log.info(`a copy of the career with ${store.get(s).host} to go on alone: ${id}`);
    return { ok: true, name };
  });
  /**
   * The clipboard, for the career's code: the page inside Rocket League never has the focus a browser asks for.
   * With a text: put there. Without: the code that lies there, and nothing else of what does.
   */
  ctx.actions.register("clip", (/** @type {any} */ q) => {
    const e = /** @type {any} */ (globalThis).__rlcIngameHost;
    const c = e && e.electron && e.electron.clipboard;
    if (!c) return { ok: false };
    if (q && typeof q.text === "string") return c.writeText(q.text.slice(0, 200)), { ok: true };
    const m = /\bBH-[A-Z0-9]{4}(?:-[A-Z0-9]{1,4}){4,9}\b/i.exec(String(c.readText() || "").slice(0, 2000));
    return { ok: !!m, code: m ? m[0].toUpperCase() : "" };
  });
  /** co-op's own things, for the pages here: the career's code, entering one, our name */
  ctx.actions.register("coop", (/** @type {any} */ q) => {
    const c = coop();
    const what = String((q && q.what) || "");
    if (!c || !c.ask || !["careerCode", "careerCodeNew", "redeem", "setName"].includes(what)) return { ok: false };
    const r = c.ask(what, q);
    push();
    return r;
  });
  ctx.actions.register("ready", () => sayReady(), { duringMatch: true });
  ctx.actions.register("say", (/** @type {any} */ q) => say(q), { duringMatch: true });
  /** a conversation, read by opening it */
  ctx.actions.register("talk", (/** @type {any} */ q) => {
    const s = state();
    if (!isPlayer(s) || (!host && !member)) return { ok: false };
    const key = String((q && q.key) || "");
    const b = talkOf(s);
    if (TALK.read(b, key)) keepTalk(), push();
    return { ok: true, key, messages: (b.chats[key] || { m: [] }).m.map((/** @type {any} */ m) => ({ ...m, name: nameOf(m.from) || m.name })) };
  }, { duringMatch: true });
  ctx.actions.register("done", (/** @type {any} */ q) => {
    const yes = !(q && q.yes === false);
    const s = state();
    if (member && s) member.done(yes), (meDone = yes ? s.currentDate : "");
    else if (host) host.done(null, yes);
    push();
    return { ok: true };
  });
  /** into a friend's career: their world comes, and with it a save of our own */
  ctx.actions.register("join", (/** @type {any} */ q) => {
    const c = coop();
    const id = String((q && q.id) || "");
    const p = c && c.peers().find((/** @type {any} */ x) => x.id === id && !x.mine);
    if (!p) return { ok: false, error: "gone" };
    const had = lifeIn(id);
    if (had) return { ok: true, save: had.save, club: had.club, date: had.date };
    if (!p.online || !p.open || p.you === false) return { ok: false, error: "offline" };
    if (p.life === false) return { ok: false, error: "other" };
    return new Promise((resolve) => {
      const m = newMember(id, () => null);
      const me = (visit = { id, member: m, resolve, at: Date.now() });
      hellos.delete(id);
      m.hello();
      push();
      const again = setInterval(() => (visit === me && !me.heard ? m.hello() : clearInterval(again)), KNOCK_MS);
      again.unref();
      const line = () => `${(c.peers().find((/** @type {any} */ x) => x.id === id) || {}).linked ? "direct link" : "relays only"}`;
      // no sign of them at all: an older version that does not know this, or their hub hangs. Not the whole wait
      setTimeout(() => {
        if (visit !== me || me.heard) return;
        visit = null;
        tell(id, "w:bye", {});
        push();
        log.warn(`into ${p.name || "a friend"}'s career: no answer in ${QUIET_MS / 1000} s (${line()})`);
        resolve({ ok: false, error: "quiet" });
      }, QUIET_MS).unref();
      setTimeout(() => {
        if (visit !== me) return;
        visit = null;
        tell(id, "w:bye", {});
        push();
        log.warn(`into ${p.name || "a friend"}'s career: they answered, their world did not come (${line()})`);
        resolve({ ok: false, error: "slow" });
      }, 90 * 1000).unref();
    });
  });

  ctx.services.provide("together", {
    active,
    /** "host", "member" or null */
    role: () => (member ? "member" : host ? "host" : null),
    /** is somebody else here now */
    company: () => !!(host ? [...host.people.values()].some((p) => p.online) : member && member.shared),
    view,
    /** the players in this career somebody real plays (never the game's to speak for), without oneself */
    people: () => new Set(host || member ? [...folk().keys()].map(Number).filter((id) => id !== Number((state() || {}).userPlayerId)) : []),
    /** does this friend live in the career that is open here (as its host or in it) */
    lives: (/** @type {string} */ id) => (host ? host.people.has(id) : !!member && id === memberLink),
    /** do we live in the career of this pairing's other end, or did we meet them in it */
    livesWith: (/** @type {string} */ id) => !!member && (id === memberLink || !!(coop() && coop().peers().some((/** @type {any} */ p) => p.id === id && p.met))),
  });

  log.info("ready");
  return () => {
    clearInterval(timer);
    clearTimeout(pushTimer);
    clearTimeout(checkTimer);
    close();
  };
};
