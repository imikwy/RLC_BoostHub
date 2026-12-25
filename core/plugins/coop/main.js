// @ts-check
"use strict";

/**
 * Co-op (step 1: pairing, online, the link; ranked together builds on it).
 *
 * One setup, once: one of two makes a code in a career (Social panel → Co-op), the other enters it in their hub. From
 * then on the two hubs find each other by themselves whenever both run: over public Nostr relays (channel.js; sealed,
 * the relays see ciphertext only) for who is online and the messages, and a direct UDP link (link.js) for the game.
 *
 * A pairing works both ways: who made the code and who entered it only matters for the pairing itself. Either side
 * invites the other into a party and hosts (the "host" of a party is the one who invited; the link takes its game
 * role per match). The host is the one truth: the friend becomes a real player of the host's career, on the host's
 * team (made with the game's own makePlayer; for the code's own career at once, for any other career at the first
 * invite); only the host's hub ever writes the host's career.
 *
 * Global data (ctx.data, not in a save: the friend has no copy of the host's career):
 *   key       this hub's Nostr key (hex)
 *   hosting   pairings whose code this hub made: { id, secret, code, created, careerId, careerName, friend: { pub, name, rating, ... }, players }
 *   joined    pairings whose code this hub entered: { id, secret, created, host: { pub, name, rating, career, careerOpen, you, path }, players }
 *   players   { careerId: playerId }: the other side's player in each of our careers (the code's career: also friend.playerId)
 * Per career (ctx.store): careerId, a random id so a pairing knows its career.
 */

const C = require("./crypto");
const CODE = require("./code");
const DOOR = require("./door");
const R = require("./relays");
const { Channel } = require("./channel");
const { Link } = require("./link");
const P = require("./party");
const M = require("./match");
const { makeGame } = require("./game");
const CAREER = require("./career");
const ROAD = require("./road");

const MAX_FRIENDS = 99;
/** a club's squad (the game's ROSTER_MAX) */
const ROSTER = 7;
/** with this many pairings their states go out less often (the relays count) */
const MANY = 15;
/** friends in a career party: a 3v3 holds six people, the host and five (friends at the host's club fill its line-up,
 *  the line-up's size still rules; friends at other clubs play when their club meets the host's) */
const CAREER_PARTY = 5;
/** the messages a party's host gets (all others go to its friends) */
const TO_HOST = new Set(["party:answer", "party:leave", "party:game", "match:joined", "match:failed", "party:ready", "train:block", "q:enter", "q:leave", "q:run"]);
/** Road to Pro together (road.js): what the friend says to the host, and what the host shows the friend. A chat line
 *  goes both ways: it is the host's when that pairing's player is in the career open here, else the friend's */
const ROAD_HOST = new Set(["road:ask", "road:vote", "road:hello"]);
const ROAD_FRIEND = new Set(["road:view", "road:recap", "road:answer"]);
const INVITE_MS = 15 * 60 * 1000;
const ADDR_REFRESH_MS = 10 * 60 * 1000;

module.exports = function activate(ctx) {
  const log = ctx.log;
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const league = (name) => {
    try {
      const f = ctx.game.get("league", name);
      return typeof f === "function" ? f : null;
    } catch (e) {
      return null;
    }
  };
  const setting = (k) => ctx.settings.get(k);
  /** seconds after a co-op match's end until each game goes to its own free play (0: it stays on the end screen) */
  const freeplayAfter = () => {
    const v = Math.round(Number(setting("afterMatch")));
    return Number.isFinite(v) && v >= 0 && v <= 60 ? v : 10;
  };

  const store = ctx.store.define({ version: 1, defaults: () => ({ careerId: null }) });

  // ------------------------------------------------------------------ global data

  function data() {
    const d = ctx.data.get();
    if (!d.key || !/^[0-9a-f]{64}$/.test(d.key)) {
      d.key = C.newSecret().toString("hex");
      ctx.data.saveNow();
    }
    if (!Array.isArray(d.hosting)) d.hosting = [];
    if (!Array.isArray(d.joined)) d.joined = [];
    // the code of a whole career (door.js): ours, and the ones we knocked at
    if (!Array.isArray(d.doors)) d.doors = [];
    if (!Array.isArray(d.knocks)) d.knocks = [];
    return d;
  }
  const save = () => ctx.data.save();
  const keyBuf = () => Buffer.from(data().key, "hex");

  // ---- a pairing, whichever side made the code
  /** we made its code (else we entered it) */
  const isMine = (e) => !!e && Object.prototype.hasOwnProperty.call(e, "careerId");
  const peerKey = (e) => (isMine(e) ? "friend" : "host");
  /** the other side as we know them: { pub, name, rating, career, careerOpen, you, path } or null */
  const peerOf = (e) => (e ? e[peerKey(e)] || null : null);
  const peerName = (e) => ((peerOf(e) || {}).name || "");
  const setPeer = (e, fields) => {
    e[peerKey(e)] = { ...(peerOf(e) || {}), ...fields };
    return e[peerKey(e)];
  };
  const allEntries = () => [...data().hosting, ...data().joined];
  const entryById = (id) => allEntries().find((e) => e.id === id) || null;
  /** the other side's player in a career of ours (by the career's co-op id) */
  function pidOf(e, cid) {
    if (!e || !cid) return null;
    const m = e.players && e.players[cid];
    if (m != null) return Number(m);
    if (isMine(e) && e.careerId === cid && e.friend && e.friend.playerId != null) return Number(e.friend.playerId); // pairings from before
    return null;
  }
  function setPid(e, cid, pid) {
    e.players = { ...(e.players || {}), [cid]: pid };
    if (isMine(e) && e.careerId === cid && e.friend) e.friend.playerId = pid;
  }

  // ------------------------------------------------------------------ the career open now

  const state = () => {
    try {
      return ctx.game.state();
    } catch (e) {
      return null;
    }
  };
  const isCareer = (s) => !!s && Array.isArray(s.players) && Array.isArray(s.teams);
  const playerOf = (s, id) => (s && Array.isArray(s.players) ? s.players.find((p) => p && p.id === Number(id)) : null) || null;
  const teamOf = (s, id) => (s && Array.isArray(s.teams) ? s.teams.find((t) => t && t.id === Number(id)) : null) || null;
  const userOf = (s) => playerOf(s, s && s.userPlayerId);
  function careerId(s) {
    if (!isCareer(s)) return null;
    const box = store.get(s);
    if (!box.careerId) box.careerId = C.hex(require("crypto").randomBytes(8));
    return box.careerId;
  }
  function careerName(s) {
    const u = userOf(s);
    const t = u ? teamOf(s, u.teamId) : teamOf(s, s && s.userTeamId);
    return (t && t.name) || (s && s.leagueName) || "";
  }

  // ------------------------------------------------------------------ network

  let pool = null;
  let link = null;
  let myAddrs = [];
  let addrTimer = null;
  /** @type {Map<string, { ch: any, role: "host"|"friend", entry: any }>} */
  const lines = new Map();

  /** for the party sync when the other side comes online: since when they are away, and who was seen once */
  const offlineSince = new Map();
  const synced = new Set();
  const SYNC_AWAY_MS = 15000;
  let partySig = "";
  function pushView() {
    safe("push", () => ctx.ui.push("changed", { at: Date.now() }));
    // other plugins (ranked: the friend's Play page) follow the party, only when it really changed: this runs on every
    // relay and link status too, and a Play page drawn again each time cannot be clicked (beta.52: inviting failed)
    const st = friend.state || {};
    const opps = st.view ? st.view.opps.map((o) => o.name).join(",") : "";
    const sig = friend.party ? JSON.stringify([friend.party, st.mode, st.kind, st.phase, st.mates, opps, friend.game && friend.game.state, friend.match && friend.match.stage]) : "";
    safe("friend flow", () => friendFlow());
    if (sig === partySig) return;
    partySig = sig;
    safe("party event", () => ctx.events.emit("coop:friend-party", { in: !!friend.party }));
  }

  /** the hub is closing: nothing opens the net again (its sockets would stay open for good) */
  let closing = false;
  async function startNet() {
    if (closing || pool || setting("enabled") === false) return;
    const d = data();
    if (!d.hosting.length && !d.joined.length && !d.doors.length && !d.knocks.length) return;
    const relays = String(setting("relays") || "")
      .split(/[\s,]+/)
      .filter((u) => /^wss?:\/\//.test(u));
    pool = new R.Pool({ relays: relays.length ? relays : undefined, log }).start();
    pool.on("status", () => pushView());
    pool.on("clock", (off) => link && link.setClock(off));
    // the link in a thread of its own (link-thread.js): the game's packets never wait for the hub's main process;
    // the plugin's own thread only if the worker cannot start (or the hidden setting "linkThread" is off)
    const linkOpts = { port: Number(setting("port")) || 0, log, stunServers: setting("stun") === false ? [] : undefined };
    link = null;
    if (setting("linkThread") !== false && !process.env.NODE_TEST_CONTEXT) {
      try {
        link = new (require("./link-thread").LinkThread)(linkOpts);
        log.info("co-op: the link runs in its own thread");
      } catch (e) {
        log.warn("co-op: the link thread could not start, the link runs in the main process:", e && e.message);
        link = null;
      }
    }
    if (!link) link = new Link(linkOpts);
    await link.start().catch((e) => log.warn("link: " + (e && e.message)));
    if (!link || !pool) return; // stopped while the link was starting
    link.setClock(pool.skew);
    link.on("up", (id) => {
      pushView();
      ctx.ui.push("link", { id, up: true });
    });
    link.on("down", (id) => pushView());
    // messages over the link: the same way in as over the relays (the pairing found by the link's id)
    link.on("message", (id12, type, body) =>
      safe("link message", () => {
        for (const l of lines.values()) if (l.entry.id.slice(0, 12) === id12) return onMessage(l, type, body);
      })
    );
    await refreshAddrs();
    addrTimer = setInterval(() => refreshAddrs(), ADDR_REFRESH_MS);
    addrTimer.unref && addrTimer.unref();
    // the ones we live with first; many of them with a breath between
    const all = [...d.joined.map((e) => [e, "friend"]), ...d.hosting.map((e) => [e, "host"])];
    for (const [e, role] of all.splice(0, 8)) open(e, role);
    const more = () => {
      const x = all.shift();
      if (!x || !pool) return;
      safe("a line", () => open(x[0], x[1]));
      setTimeout(more, 15);
    };
    more();
    for (const x of d.doors) openDoor(x);
    for (const x of d.knocks) knock(x);
    log.info(`co-op: ${d.hosting.length} hosted, ${d.joined.length} joined; link on port ${link.port}`);
  }

  async function refreshAddrs() {
    if (!link || !link.sock) return;
    const stunOn = setting("stun") !== false;
    myAddrs = stunOn ? await link.addresses({ upnp: setting("upnp") !== false }).catch(() => []) : await require("./net").candidates(link.port, []).catch(() => []);
    if (setting("localhost")) myAddrs = [`127.0.0.1:${link.port}`]; // tests: both hubs on one PC
    if (process.env.BOOSTHUB_NOLINK) myAddrs = []; // tests: two who cannot reach each other, everything over the relays
    publishAll();
  }

  function stopNet() {
    for (const l of lines.values()) safe("close", () => l.ch.stop(true));
    lines.clear();
    for (const x of doors.values()) x.stop();
    doors.clear();
    clearInterval(addrTimer);
    if (link) link.stop();
    link = null;
    // a moment for the "offline" states to leave
    const p = pool;
    pool = null;
    if (p) setTimeout(() => p.stop(), 300);
  }

  // ---- one code for the whole career (door.js)
  /** @type {Map<string, any>} the open doors and knocks, by the code's id */ const doors = new Map();
  const nameNow = () => {
    const s = state();
    const u = isCareer(s) ? userOf(s) : null;
    return (u && u.name) || data().name || "";
  };
  /** ours: whoever knocks gets a pairing of their own */
  function openDoor(x) {
    if (!pool || doors.has(x.id)) return;
    const secret = Buffer.from(x.secret, "hex");
    const door = new DOOR.Door({ pool, secret, key: keyBuf() }).start();
    doors.set(x.id, door);
    door.on("card", (pub, card) =>
      safe("a knock", () => {
        const d = data();
        if (d.hosting.some((e) => e.friend && e.friend.pub === pub && e.door === x.id)) return;
        // somebody we ended it with stays out; who left themself may knock again
        const out = x.out && x.out[pub];
        if (out != null && (out < 0 || card.at <= out)) return;
        if (d.hosting.filter((e) => e.careerId === x.careerId).length >= MAX_FRIENDS) return log.warn("co-op: the career is full, a knock was not answered");
        const own = DOOR.pairSecret(keyBuf(), pub, secret);
        const entry = { id: CODE.derive(own).id, secret: own.toString("hex"), code: "", door: x.id, created: new Date().toISOString(), careerId: x.careerId, careerName: x.careerName, friend: { pub, name: card.name } };
        d.hosting.push(entry);
        ctx.data.saveNow();
        open(entry, "host");
        log.info(`co-op: ${card.name || "somebody"} came in with the career's code (${entry.id})`);
        ctx.ui.push("party", { kind: "code", name: card.name });
        pushView();
      })
    );
    door.leave({ name: nameNow() });
  }
  /** a friend's: until their card is there (the relays keep it) */
  function knock(x) {
    if (!pool || doors.has(x.id)) return;
    const secret = Buffer.from(x.secret, "hex");
    const k = new DOOR.Knock({ pool, secret, key: keyBuf() }).start();
    doors.set(x.id, k);
    k.leave({ name: nameNow() });
    k.on("card", (pub, card) =>
      safe("a door", () => {
        const d = data();
        if (d.joined.some((e) => e.door === x.id)) return;
        const own = DOOR.pairSecret(keyBuf(), pub, secret);
        const entry = { id: CODE.derive(own).id, secret: own.toString("hex"), door: x.id, created: new Date().toISOString(), host: { pub, name: card.name } };
        d.joined.push(entry);
        ctx.data.saveNow();
        open(entry, "friend");
        log.info(`co-op: ${card.name || "the host"}'s door is open (${entry.id})`);
        pushView();
      })
    );
  }
  /** the code of the career that is open (or about to start: careerId null) */
  function doorOf(cid, name) {
    const d = data();
    let x = d.doors.find((y) => y.careerId === cid);
    if (!x) {
      const { code, secret } = CODE.create(true);
      x = { id: CODE.derive(secret).id, secret: secret.toString("hex"), code, created: new Date().toISOString(), careerId: cid, careerName: name, out: {} };
      d.doors.push(x);
      ctx.data.saveNow();
      log.info(`co-op: a code for everybody of ${name || "the career about to start"} (${x.id})`);
    }
    startNet().then(() => openDoor(x));
    return x;
  }
  /** a pairing that came through a door ended: who ended it decides whether they may come back with the same code */
  function shut(e, forGood) {
    const x = e && e.door && data().doors.find((y) => y.id === e.door);
    if (x && e.friend && e.friend.pub) x.out = { ...(x.out || {}), [e.friend.pub]: forGood ? -1 : Date.now() };
    if (e && e.door && !isMine(e)) {
      const d = data();
      d.knocks = d.knocks.filter((y) => y.id !== e.door);
      const k = doors.get(e.door);
      if (k) k.stop(), doors.delete(e.door);
    }
  }

  /** one pairing on the relays (and the link once both know where the other is) */
  function open(entry, role) {
    if (!pool || lines.has(entry.id)) return;
    const secret = Buffer.from(entry.secret, "hex");
    const peer = role === "host" ? (entry.friend && entry.friend.pub) || null : (entry.host && entry.host.pub) || null;
    const ch = new Channel({ pool, secret, key: keyBuf(), role, peer, heartbeatMs: allEntries().length > MANY ? 170 * 1000 : undefined }).start();
    ch.direct = () => !!(link && link.linked(entry.id.slice(0, 12)));
    const l = { ch, role, entry };
    lines.set(entry.id, l);
    ch.on("bound", (pub) => {
      if (role === "host") entry.friend = { ...(entry.friend || {}), pub };
      else entry.host = { ...(entry.host || {}), pub };
      save();
    });
    ch.on("state", (st) => onState(l, st));
    ch.on("online", (on) => {
      pushView();
      ctx.events.emit("coop:peer", { id: entry.id, online: !!on });
      if (pidHere(entry) != null) ctx.events.emit("coop:friend-online", { id: entry.id, playerId: pidHere(entry), online: !!on });
      // host: a friend of the party went offline or came back (ranked calls off a match that is not on yet)
      if (host.members.has(entry.id)) ctx.events.emit("coop:party", { kind: "online", id: entry.id, playerId: pidHere(entry), online: !!on });
      // the other side came online: they hear where they stand. Not in our party: "closed" (a friend whose hub still
      // thinks it is in our party from before our restart leaves it). In it: the party again (a friend whose hub
      // restarted is in no party any more and says so: party:leave).
      // Only after they were really away (or the first time since our start), never while an invite is open: a short
      // flicker of the online state right after a yes sent "closed" to a friend who had just joined (the host saw
      // them in the party, they saw no party: ikwy and champ).
      const was = offlineSince.get(entry.id);
      if (!on) {
        if (!was) offlineSince.set(entry.id, Date.now());
        return;
      }
      offlineSince.delete(entry.id);
      setTimeout(() => safe("face", () => sendFace(entry.id)), 2500);
      // a friend of the remembered career party is back: invited back once the sync below is through
      setTimeout(() => safe("rejoin", () => rejoin(entry.id)), 4000);
      const firstTime = !synced.has(entry.id);
      synced.add(entry.id);
      if (!firstTime && !(was && Date.now() - was > SYNC_AWAY_MS)) return;
      setTimeout(
        () =>
          safe("party sync", () => {
            if (host.invited.has(entry.id) || friend.party === entry.id) return;
            partyTo(entry.id, host.members.has(entry.id) ? null : { closed: true });
          }),
        1500
      );
    });
    ch.on("message", (type, body) => onMessage(l, type, body));
    publish(l);
  }

  /** the other side's player in the career open now (null without a career or before their first invite) */
  const pidHere = (e) => {
    const s = state();
    return isCareer(s) ? pidOf(e, careerId(s)) : null;
  };

  /** everybody hears about us again. Signing takes some milliseconds each: with many friends one after the other, with
   *  a breath between them, so the hub never stands still (their heartbeats stay spread out by it too) */
  let round = 0;
  function publishAll() {
    const mine = ++round;
    const list = [...lines.values()];
    if (list.length <= 8) return list.forEach((l) => publish(l));
    const next = () => {
      if (mine !== round) return; // a newer round says it all again
      const l = list.shift();
      if (!l) return;
      if (lines.get(l.entry.id) === l) safe("publish", () => publish(l));
      setTimeout(next, 15);
    };
    next();
  }

  /** what we tell the other side about us (the same both ways): our name and rating, the career we have open, and
   *  their player in it */
  function publish(l) {
    const s = state();
    const u = isCareer(s) ? userOf(s) : null;
    const d = data();
    const open = isCareer(s);
    const pid = open ? pidOf(l.entry, careerId(s)) : null;
    const you = pid != null ? playerOf(s, pid) : null;
    l.ch.setState({
      online: true,
      addrs: myAddrs,
      name: (u && u.name) || d.name || "",
      rating: u ? Number(u.rating) || null : null,
      career: open ? careerName(s) : "",
      careerOpen: open,
      you: you ? { playerId: you.id, name: you.name, rating: you.rating, team: careerName(s) } : null,
      // our own ranked MMR (ranked's useMyRanks): the friend's leaderboards show us at it. Left out without a career
      // open: the other side keeps what it knew
      ranks: open ? ranksNow() : undefined,
      // what this hub can do (an older one sends none): "career-match" = career matches together (match:prepare,
      // the career kind of a result, a team in match:join)
      // "together" = a career lived in together (only with the menu that has its pages)
      caps: ["career-match", ...(ctx.services.has("together") && ctx.services.get("together").active() ? ["together"] : [])],
      // the career they can live in (together): its club and day, for the screen that offers it
      // is the career open here the one this code belongs to? Only there the other side can live (an older hub says
      // nothing: taken as yes). A player of theirs in another career of ours is a guest of the old kind
      life: open && l.role === "host" ? l.entry.careerId === careerId(s) && !(teamOf(s, s.userTeamId) || {}).rlcFreeAgent : undefined,
      home: open && l.role === "host" ? { club: String((teamOf(s, s.userTeamId) || {}).name || "").slice(0, 40), date: String(s.currentDate || ""), season: Number(s.season) || 1 } : null,
      // Road to Pro: is the career open here one their player walks with us? (else their road is of another career)
      road: open ? roadHost(pid) : undefined,
    });
  }

  /** our own ranked ranks for the friends' leaderboards (party.js cleanRanks), lent by ranked; undefined without it */
  let myRanks = null;
  let ranksSent = "";
  function ranksNow() {
    const r = myRanks ? safe("my ranks", () => myRanks(), null) : null;
    ranksSent = JSON.stringify(r || null);
    return r || undefined;
  }
  /** our MMR may have moved: every friend hears it, once per change */
  function ranksChanged() {
    if (!myRanks || !isCareer(state())) return;
    const before = ranksSent;
    ranksNow();
    if (ranksSent !== before) publishAll();
  }

  /** the other sides' addresses as they last said them (for a match link between two friends, made by the host) */
  const peerAddrs = new Map();
  function onState(l, st) {
    if (Array.isArray(st.addrs) && st.addrs.length) peerAddrs.set(l.entry.id, st.addrs.slice(0, 8).map(String));
    const was = peerOf(l.entry) || {};
    const caps = Array.isArray(st.caps) ? st.caps.filter((c) => typeof c === "string").map((c) => c.slice(0, 24)).slice(0, 16) : [];
    const peer = setPeer(l.entry, { name: String(st.name || "").slice(0, 32) || was.name || "", career: String(st.career || ""), careerOpen: !!st.careerOpen, you: st.you || null, caps });
    // they are here: no need to knock any more
    if (l.entry.door && !isMine(l.entry) && doors.has(l.entry.door)) {
      doors.get(l.entry.door).stop();
      doors.delete(l.entry.door);
      data().knocks = data().knocks.filter((x) => x.id !== l.entry.door);
    }
    if (st.rating) peer.rating = Number(st.rating);
    const h = st.home && typeof st.home === "object" ? st.home : null;
    peer.home = h ? { club: String(h.club || "").slice(0, 40), date: /^\d{4}-\d\d-\d\d$/.test(h.date) ? h.date : "", season: Math.max(1, Math.min(999, Number(h.season) || 1)) } : null;
    peer.life = typeof st.life === "boolean" ? st.life : null;
    ctx.events.emit("coop:peer", { id: l.entry.id, online: !!st.online });
    if (st.careerOpen && typeof st.road === "boolean") peer.roadOn = st.road;
    const ranks = P.cleanRanks(st.ranks);
    if (ranks) peer.ranks = ranks;
    // the code's own career has the other side as a player at once (as always); other careers at the first invite
    if (isMine(l.entry)) safe("friend player", () => ensureFriendPlayer(l.entry));
    if (st.online) setTimeout(() => safe("career:you", () => sendYou(l.entry, true)), 1000);
    // a friend who just came online hears of our stream at once
    if (st.online && liveSent && liveSent.startsWith("[true")) setTimeout(() => safe("live", () => liveTick(true)), 1500);
    save();
    if (link && Array.isArray(st.addrs) && st.addrs.length) link.connect(l.entry.id.slice(0, 12), CODE.derive(Buffer.from(l.entry.secret, "hex")).link, l.role, st.addrs);
    pushView();
  }

  /** message ids seen lately: the same message comes over the link and over the relays */
  const seenMsgs = new Map();
  const roadParts = ROAD.makeJoiner();
  function onMessage(l, type, body) {
    if (type === "road:part") {
      const whole = roadParts.add(l.entry.id, body);
      if (whole) onMessage(l, whole.type, whole.body);
      return;
    }
    const mid = body && typeof body === "object" && typeof body._m === "string" ? body._m : null;
    if (mid) {
      if (seenMsgs.has(mid)) return;
      seenMsgs.set(mid, Date.now());
      if (seenMsgs.size > 500) for (const [k, t] of seenMsgs) if (Date.now() - t > 10 * 60 * 1000) seenMsgs.delete(k);
    }
    if (type === "live:state" || type === "live:chat" || type === "live:lines") {
      // a stream: the other side went live (or ended it), or writes in ours (either side may stream)
      const b = P.clean(type, body);
      if (b) safe(type, () => liveGot(l, type, b));
      return;
    }
    if (type === "you:face") {
      // the other side's picture for the party in the header (either side may send it)
      const b = P.clean(type, body);
      if (b) {
        setPeer(l.entry, { face: b.img });
        save();
        pushView();
        safe("header", () => ctx.ui.push("faces", {}));
      }
      return;
    }
    if (/^road:/.test(type)) {
      const b = P.clean(type, body);
      if (!b) return log.warn(`co-op: a message "${String(type).slice(0, 30)}" that does not fit was dropped`);
      safe(type, () => roadGot(l, type, b));
      return;
    }
    if (/^(party|match|career|train|q):/.test(type)) {
      const b = P.clean(type, body);
      if (!b) return log.warn(`co-op: a message "${String(type).slice(0, 30)}" that does not fit was dropped`);
      // by what the message is, not by who made the code: either side can be a party's host
      safe(type, () => (TO_HOST.has(type) ? hostGot(l, type, b) : friendGot(l, type, b)));
      return;
    }
    ctx.events.emit("coop:message", { id: l.entry.id, role: l.role, type, body });
    ctx.ui.push("message", { id: l.entry.id, role: l.role, type, body });
  }

  // ------------------------------------------------------------------ Road to Pro together (road.js)
  //
  // The host's road-to-pro plugin owns the road: it hears the friend through coop:road and answers through the service
  // (roadTell). The friend's hub keeps what the host shows with the pairing (peer.road, peer.roadChat), so the view is
  // there while the host is away too.

  function roadGot(l, type, b) {
    const id = l.entry.id;
    const pid = pidHere(l.entry);
    const name = peerName(l.entry);
    // a chat line from a friend is for the road open here; one from a host's hub (host) is for the friend's side
    const mineToHost = ROAD_HOST.has(type) || (type === "road:chat" && !b.host);
    if (mineToHost) {
      if (pid != null) ctx.events.emit("coop:road", { type, id, playerId: pid, name, body: b });
      return;
    }
    if (!ROAD_FRIEND.has(type) && type !== "road:chat") return;
    const peer = peerOf(l.entry) || {};
    if (type === "road:view") {
      const { chat, ...v } = b;
      // an older look that took the slow way: the newer one stays (an hour back is a changed clock, not a late message)
      if (peer.road && peer.road.key === v.key && v.at < peer.road.at && peer.road.at - v.at < 3600000) return;
      // another career of theirs: its own chat
      const same = peer.road && peer.road.key === v.key;
      setPeer(l.entry, { road: v, roadOn: true, roadChat: ROAD.mergeChat(same ? peer.roadChat : [], chat) });
      save();
      for (const x of ROAD.news(peer.road, v)) ctx.ui.push("road", { kind: "news", id, name, what: x.kind, x: x.x });
    } else if (type === "road:chat") {
      if ((peer.roadChat || []).some((x) => x.id === b.id)) return;
      setPeer(l.entry, { roadChat: ROAD.mergeChat(peer.roadChat, [{ ...b, me: false, from: b.from || name, at: b.at || Date.now() }]) });
      save();
      gameToast(b.from || name, b.text);
      ctx.ui.push("road", { kind: "chat", id, name: b.from || name, text: b.text });
    } else if (type === "road:recap") {
      // it counts in the career open here too (6Mans points, prize money): `own` is what it brought
      const rtp = ctx.services.has("road-to-pro") ? safe("road", () => ctx.services.get("road-to-pro"), null) : null;
      const own = rtp && typeof rtp.creditGuest === "function" ? safe("own career", () => rtp.creditGuest(b, name), null) : null;
      const recap = { ...b, own: own || null };
      setPeer(l.entry, { roadRecap: recap });
      save();
      ctx.ui.push("road", { kind: "recap", id, name, recap });
    } else if (type === "road:answer") {
      setPeer(l.entry, { roadAsked: null });
      if (!b.yes) gameToast(name, lang() === "de" ? "Gerade nicht" : "Not right now");
      ctx.ui.push("road", { kind: "answer", id, name, ...b });
    }
    pushView();
  }
  /** is the road of the career open here one that this player walks with us? */
  const roadHost = (pid) => {
    const r = ctx.services.has("road-to-pro") ? safe("road", () => ctx.services.get("road-to-pro"), null) : null;
    return !!(r && pid != null && typeof r.withFriend === "function" && safe("road friend", () => r.withFriend(pid), false));
  };
  /** a short note in our own Rocket League while it is in the menu or free play (nothing during a match) */
  const plain = (x) => String(x || "").replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/Ä/g, "Ae").replace(/Ö/g, "Oe").replace(/Ü/g, "Ue").replace(/\u00df/g, "ss").replace(/[^\x20-\x7e]/g, "");
  function gameToast(title, text) {
    const st = safe("plugin status", () => game.pluginStatus(), null);
    if (!st || !st.alive || !["menu", "freeplay"].includes(String(st.where))) return false;
    const line = plain(text).trim().slice(0, 80);
    return line ? bmSend({ cmd: "training-toast", title: plain(title).toUpperCase().slice(0, 24) || "CO-OP", line }) : false;
  }
  /** the friend: something said to a host whose road we are on; false when that host is not there */
  function roadSay(id, type, body) {
    const l = lineOf(id);
    const p = l && peerOf(l.entry);
    if (!l || !l.ch.online || !p || !p.road || !p.careerOpen || p.roadOn === false) return false;
    tell(id, type, body);
    return true;
  }
  ctx.actions.register(
    "roadAsk",
    (q) => {
      const b = ROAD.clean("road:ask", q);
      if (!b || !roadSay(String(q.pair || ""), "road:ask", b)) return { ok: false, error: "offline" };
      setPeer(entryById(q.pair), { roadAsked: { ...b, at: Date.now() } });
      pushView();
      return { ok: true };
    },
    { duringMatch: true }
  );
  ctx.actions.register(
    "roadChat",
    (q) => {
      const text = String((q && q.text) || "").replace(/\s+/g, " ").trim().slice(0, ROAD.CHAT_MAX);
      const e = entryById(q && q.pair);
      const line = { id: require("crypto").randomBytes(6).toString("hex"), text, from: String(((e && (peerOf(e) || {}).you) || {}).name || data().name || "").slice(0, 32), at: Date.now() };
      if (!text || !e || !roadSay(e.id, "road:chat", line)) return { ok: false, error: text ? "offline" : "empty" };
      setPeer(e, { roadChat: ROAD.mergeChat((peerOf(e) || {}).roadChat, [{ ...line, me: true }]) });
      save();
      pushView();
      return { ok: true };
    },
    { duringMatch: true }
  );
  ctx.actions.register(
    "roadVote",
    (q) => {
      const b = ROAD.clean("road:vote", q);
      return { ok: !!b && roadSay(String(q.pair || ""), "road:vote", b) };
    },
    { duringMatch: true }
  );
  /** the friend opened the road: the newest from the host, and the last recap was seen */
  ctx.actions.register(
    "roadOpen",
    (q) => {
      const e = entryById(q && q.pair);
      if (!e) return { ok: false };
      if ((peerOf(e) || {}).roadRecap && q.seen) setPeer(e, { roadRecap: null });
      roadSay(e.id, "road:hello", {});
      return { ok: true };
    },
    { duringMatch: true }
  );

  // ------------------------------------------------------------------ ranked together
  //
  // The party lives in the host's career (ranked's party, the friend as one of its mates); what is live (who was
  // invited, who answered, whose Rocket League is ready, the match start) lives here, in memory. Ranked asks through
  // the service below and hears back through events: coop:party { kind: join | leave | game, id, playerId },
  // coop:stage { match, stage, msg }, coop:result { match, ... }, coop:failed { match, why }.

  const bmSvc = () => (ctx.services.has("bm-plugin") ? safe("bm-plugin", () => ctx.services.get("bm-plugin"), null) : null);
  const game = makeGame({ ctx, log, bm: bmSvc });
  const bmSend = (body) => {
    const b = bmSvc();
    const { cmd, ...rest } = body;
    return !!(b && safe("bm send", () => b.send(cmd || "coop", rest), false));
  };
  const say = (msg) => ctx.ui.push("game", { msg: String(msg || "") });

  // ---- titles in co-op: everybody's title over everybody's car. The host's titles file gets the host's career lines
  // (bots and the host) and each friend's own title under the friend's name in Rocket League; each friend's file gets
  // the host's lines (the host under its name, not "@you") and the friend's own title as "@you".
  const titlesSvc = () => (ctx.services.has("titles") ? safe("titles", () => ctx.services.get("titles"), null) : null);
  function hostTitles(run) {
    const T = titlesSvc();
    if (!T || !run.titleLines) return;
    const lines = run.titleLines.slice();
    for (const f of run.friendTitles.values()) {
      const key = f.name && f.line ? T.keyOf(f.name) : null;
      if (key) lines.push(`${key}\t${f.line}`);
    }
    safe("host titles", () => T.writeLines(lines));
    // our plugin's title rows: everybody as the hub has them, held, with effects (the friends' looks came with their join)
    const looksOn = typeof T.looks === "function" && typeof T.sendLooks === "function";
    const own = looksOn ? safe("own look", () => T.ownLook(), null) : null;
    const lineLooks = looksOn ? safe("looks", () => T.looks(run.titleLines.filter((l) => !l.startsWith("@you\t"))), []) : [];
    const friendLooks = [];
    for (const [fid, t] of run.friendTitles) {
      const key = t.name && t.look ? T.keyOf(t.name) : null;
      if (key) friendLooks.push({ fid, look: { key, ...t.look } });
    }
    if (looksOn) safe("host looks", () => T.sendLooks([...(own ? [{ key: "@you", ...own }] : []), ...lineLooks, ...friendLooks.map((x) => x.look)], "co-op match"));
    // to each friend: the host under its in-game name, the other friends under theirs (the friend is "@you" itself)
    const me = safe("plugin status", () => (game.pluginStatus().coop || {}).me, "") || (run.names && run.names.me) || "";
    const meKey = me ? T.keyOf(me) : null;
    for (const f of run.friends) {
      const out = [];
      for (const l of run.titleLines) {
        if (!l.startsWith("@you\t")) out.push(l);
        else if (meKey) out.push(meKey + l.slice(4));
      }
      for (const [id, t] of run.friendTitles) {
        const key = id !== f.id && t.name && t.line ? T.keyOf(t.name) : null;
        if (key) out.push(`${key}\t${t.line}`);
      }
      // the looks for this friend: the host under its in-game name, the bots, the other friends (the friend adds itself)
      const looks = looksOn ? [...(own && meKey ? [{ key: meKey, ...own }] : []), ...lineLooks, ...friendLooks.filter((x) => x.fid !== f.id).map((x) => x.look)] : [];
      const text = JSON.stringify([out, looks]);
      if (run.titleSent.get(f.id) === text) continue;
      run.titleSent.set(f.id, text);
      tell(f.id, "match:titles", { match: run.id, lines: out, looks });
    }
  }

  // ------------------------------------------------------------------ streams: live together
  //
  // Whoever is live on Twitch in their career (creator-hub) tells every friend who is online; they see "LIVE" with
  // the title and can write in that chat: their lines show in the stream's chat in the hub and in Rocket League, with
  // their name, as a real person in the chat. Both ways: the host or a friend may stream.
  const LIVE_STALE_MS = 3 * 60 * 1000;
  const peerLive = new Map(); // pairing id -> { title, viewers, at }
  const creatorSvc = () => (ctx.services.has("creator-hub") ? safe("creator-hub", () => ctx.services.get("creator-hub"), null) : null);
  /** a friend's stream as we last heard it, while it is fresh */
  function liveOf(id) {
    const x = peerLive.get(id);
    if (!x) return null;
    if (Date.now() - x.at > LIVE_STALE_MS) {
      peerLive.delete(id);
      return null;
    }
    return { title: x.title, viewers: x.viewers };
  }
  function liveGot(l, type, b) {
    const id = l.entry.id;
    if (type === "live:state") {
      const was = peerLive.has(id);
      if (b.on) peerLive.set(id, { title: b.title, viewers: b.viewers, at: Date.now() });
      else peerLive.delete(id);
      if (b.on && !was) ctx.ui.push("live", { id, name: peerName(l.entry), title: b.title });
      if (was !== b.on) pushView();
      return;
    }
    const c = creatorSvc();
    if (type === "live:lines") return void (c && typeof c.mateStream === "function" && c.mateStream(peerName(l.entry) || "Friend", b));
    // live:chat: a friend writes in our stream
    if (c && typeof c.guestChat === "function" && c.guestChat(peerName(l.entry) || "Friend", b.text)) log.info(`co-op: ${peerName(l.entry) || "a friend"} wrote in the stream's chat`);
  }
  let liveSent = "";
  let liveSentAt = 0;
  /** our own stream to every online friend: on a change at once, else once a minute (so theirs never goes stale) */
  function liveTick(force) {
    const c = creatorSvc();
    const s = state();
    const live = c && typeof c.live === "function" && isCareer(s) ? safe("live", () => c.live(s), null) : null;
    const body = live ? { on: true, title: String(live.title || "").slice(0, 80), viewers: Math.max(0, Math.round(Number(live.viewers) || 0)) } : { on: false };
    const sig = JSON.stringify([body.on, body.title]);
    if (!force && sig === liveSent && (!body.on || Date.now() - liveSentAt < 60000)) return;
    // nothing to say: never live since the start
    if (!body.on && !liveSent) return;
    liveSent = sig;
    liveSentAt = Date.now();
    for (const e of allEntries()) {
      const l = lineOf(e.id);
      if (l && l.ch.online) tell(e.id, "live:state", body);
    }
  }
  /** who plays with us sees our stream's chat in their Rocket League too (over the direct link only: it is a lot of small talk) */
  const linesTimer = setInterval(() => safe("live lines", () => {
    const with4 = [...host.members, ...(friend.party ? [friend.party] : [])];
    const c = with4.length && link ? creatorSvc() : null;
    const x = c && typeof c.lines === "function" ? c.lines(4) : null;
    if (x) for (const id of with4) link.sendMsg(id.slice(0, 12), "live:lines", x);
  }), 4000);
  if (linesTimer && typeof linesTimer.unref === "function") linesTimer.unref();
  const liveTimer = setInterval(() => safe("live tick", () => liveTick(false)), 10000);
  if (liveTimer && typeof liveTimer.unref === "function") liveTimer.unref();
  ctx.actions.register("liveChat", (q) => {
    const id = q && typeof q.id === "string" ? q.id : "";
    const text = String((q && q.text) || "").replace(/\s+/g, " ").trim().slice(0, 120);
    const l = lineOf(id);
    if (!text || !l || !l.ch.online || !liveOf(id)) return { ok: false };
    tell(id, "live:chat", { text });
    return { ok: true };
  });

  /** our scoreboard for the friends too (only the host's hub knows the teams): the board this PC's match just got
   *  (car-presets keeps it for 15 minutes), to each friend once; one from before this match is not this one's */
  function hostBoard(run) {
    const bm = bmSvc();
    const sh = bm && typeof bm.sharedBoard === "function" ? safe("shared board", () => bm.sharedBoard(), null) : null;
    if (!sh || !sh.profile || sh.at < run.at - 2 * 60 * 1000) return;
    const body = { match: run.id, board: sh.profile, logos: sh.logos || [], people: sh.people || [] };
    const text = JSON.stringify(body);
    for (const f of run.friends) {
      if (run.boardSent.get(f.id) === text) continue;
      run.boardSent.set(f.id, text);
      tell(f.id, "match:board", body);
    }
  }

  const LIFE = require("./career-life");
  /** the training plugin's pure rules (free play blocks, XP, the daily limit), lazily: the co-op plugin works without it */
  let trainModel;
  const TM = () => {
    if (trainModel === undefined) trainModel = safe("training rules", () => require("../training/model"), null);
    return trainModel;
  };
  /** the XP scale the user set for training (Settings → Training), from its plugin; 1 without it */
  const trainScale = () => {
    const t = ctx.services.has("training") ? safe("training", () => ctx.services.get("training"), null) : null;
    const v = t && typeof t.scale === "function" ? Number(safe("training scale", () => t.scale(), 1)) : 1;
    return v > 0 ? v : 1;
  };
  const host = {
    ready: new Map(), // pairing id -> ready | training | match | away (the party's calendar)
    forceUntil: 0, // "continue anyway": the calendar does not wait until then
    waitSaid: 0, // when the host was last told whom the calendar waits for
    waitTold: new Map(), // pairing id -> when that friend last heard "the host wants to go on"
    invited: new Map(), // pairing id -> { mode, at }
    members: new Set(), // pairing ids in the party (they said yes)
    seated: new Set(), // of these, the ones a career together put there (seat)
    game: new Map(), // pairing id -> { state, why }
    phase: "idle",
    mode: 2,
    kind: "ranked", // what the party is for: ranked (a queue) or career (the career's matches)
    match: null, // { id, num, mode, friends, cancelled, joined: Map, failed: Map, stage, names }
    view: null, // the match as ranked shows it, for the friends' guest screens (phase(..., view))
    viewAt: 0,
  };
  const friend = {
    invites: new Map(), // pairing id -> { mode, host, career, at }
    party: null, // pairing id of the host whose party we are in
    seat: null, // the last one whose party we are in because we live in one career (never asked for)
    q: null, // our own search in that host's career (shared queue): { host, mode, since, phase, view }
    qRun: null, // our own match from that queue, hosted here: { id, num, host, names, ... }
    qJoin: null, // a friends' match from that queue that another friend's game hosts: { match, num, link, team }
    state: null, // the host's last party:state
    game: { state: "off", why: "" },
    preparing: false,
    match: null, // { id, num, stage, cancelled, why }
    shown: "", // the guest screen's last step, pushed to the window once each
    // the host's matches that are over here (result or called off): a stage message for one of them that comes late
    // (the messages take different ways) must not bring it back. It did: a friend showed "in a match" for ever
    done: new Set(),
    result: null, // the last match:result
    away: false, // we said we are not ready (the party's calendar waits)
    readySent: null, // what we last told the host about us
    fp: null, // the free play tracker (training for our player in the host's career)
    train: null, // the last train:got
  };
  /** the pairing behind a player of the career open now */
  const entryOfPlayer = (pid) => {
    const s = state();
    const cid = isCareer(s) ? careerId(s) : null;
    return (cid && pid != null && allEntries().find((e) => pidOf(e, cid) === Number(pid))) || null;
  };
  const lineOf = (id) => lines.get(id) || null;
  /** a message to the other side: over the direct link at once when it is up (party invites in a moment, not after
   *  the relays' seconds to minutes), and over the relays as always; "_m" lets the receiver drop the second copy */
  const tell = (id, type, body) => {
    const l = lineOf(id);
    if (!l) return;
    const b = body && typeof body === "object" && !Array.isArray(body) ? { ...body, _m: require("crypto").randomBytes(6).toString("hex") } : body;
    // a road is too big for one packet of the link: in parts (road.js), so the friend sees it at once
    const parts = link && type.startsWith("road:") ? ROAD.split(type, b) : [];
    if (parts.length) for (const p of parts) safe("link message", () => link.sendMsg(id.slice(0, 12), "road:part", p));
    else if (link) safe("link message", () => link.sendMsg(id.slice(0, 12), type, b));
    l.ch.send(type, b).catch(() => {});
  };

  /** Rocket League or the hub to the front (keep-rl-open's "rl-window"; nothing when it is off or not there) */
  const toFront = (to, why) => {
    const w = ctx.services.has("rl-window") ? safe("rl-window", () => ctx.services.get("rl-window"), null) : null;
    if (w && typeof w[to === "game" ? "toGame" : "toHub"] === "function") safe("rl-window", () => w[to === "game" ? "toGame" : "toHub"](why));
  };
  /**
   * Our own ranked match from a host's queue (nobody of their career found in time): our game hosts it, our RLBot
   * brings the bots, the cars made by our own game from what the host sent (botCarFor). The steps go to the host; the
   * result too (bm:coop-result), and the host counts it in its career and sends our result screen.
   */
  async function runOwnMatch(hostId, b) {
    const report = (kind, extra) => tell(hostId, "q:run", { match: b.match, kind, ...(extra || {}) });
    let carFor = null;
    try {
      carFor = ctx.game.get("main", "botCarFor");
    } catch (e) {
      carFor = null;
    }
    if (typeof carFor !== "function") return report("failed", { why: "game" });
    let cars;
    try {
      // ranked: the strengths come from the MMR alone, not from this PC's strength settings (the bots plugin)
      const diff = { ...(b.diff || {}), rlcRanked: true };
      cars = b.bots.map((x) => {
        const car = carFor(x.player, x.team, x.points, x.club, x.isHome, diff, x.seat, 0);
        if (!car) throw new Error("botCarFor gave nothing");
        return { ...car, name: String(car.name || x.player.name || "Bot").slice(0, 32) };
      });
    } catch (e) {
      log.warn("co-op: own match: the bots could not be built: " + (e && e.message));
      return report("failed", { why: "bots" });
    }
    const hostName = peerName(entryById(hostId));
    // friends of the host's career who play it with us (the host paired us): each joins over a link of the match's own
    const peers = b.duel && b.duel.role === "host" ? b.duel.peers : [];
    const friends = peers.map((x) => ({ id: `q${x.pid}`, pid: x.pid, name: x.name, team: x.team, link: x.link }));
    if (link) for (const x of peers) safe("match link", () => link.connect(x.link, Buffer.from(x.key, "hex"), "host", x.addrs));
    const run = { id: b.match, num: M.numOf(b.match), mode: b.mode, friends, cars, seconds: b.seconds, kind: "ranked", host: hostId, cancelled: false, names: null, stage: "game", watch: null, joined: new Map(), failed: new Map(), askedJoin: false };
    friend.qRun = run;
    friend.q = { host: hostId, mode: b.mode, since: (friend.q && friend.q.since) || Date.now(), phase: "starting", view: b.view ? { ...b.view, at: Date.now() } : null };
    log.info(`co-op: our own ranked ${b.mode}v${b.mode} ${run.id} from ${hostName || "the host"}'s queue: hosted here with ${cars.length} bots${friends.length ? `, with ${friends.map((f) => f.name).join(", ")}` : ""}`);
    pushView();
    ctx.events.emit("coop:q", { phase: "starting", name: hostName });
    coopMenu(b.mode, false, "ranked", "", null, true);
    const r = await M.hostMatch(run, {
      lanLobby: setting("lanLobby") === true,
      freeplay: freeplayAfter(),
      prepare: (sayIt, cancelled) => game.prepare("host", sayIt, cancelled),
      spawnBots: (c, map) => game.spawnBots(c, run.num, map),
      reports: (c) => game.reports(c),
      bmSend,
      status: () => game.pluginStatus(),
      // "join now" to the friends goes through the host (we are not paired with them); their game port opens here
      tell: (fid, type) => {
        if (type !== "match:join" || run.askedJoin) return;
        run.askedJoin = true;
        if (link) for (const f of friends) safe("match link", () => link.openHost(f.link));
        report("join");
      },
      joined: () => run.joined,
      failed: () => run.failed,
      stage: (st) => {
        run.stage = st;
        report("stage", { stage: st });
        if (friend.q && friend.q.host === hostId) friend.q.phase = st === "playing" ? "playing" : "starting";
        pushView();
        if (st === "kickoff") toFront("game", "own ranked kickoff");
      },
      cancelled: () => run.cancelled || friend.qRun !== run,
      log,
    });
    if (friend.qRun !== run) return;
    if (!r.ok) {
      friend.qRun = null;
      friend.q = null;
      log.warn(`co-op: our own ranked match ${run.id} did not start: ${r.why}`);
      report("failed", { why: r.why });
      pushView();
      ctx.events.emit("coop:q", { phase: "idle", why: r.why, name: hostName });
      return;
    }
    run.names = r.names;
    for (const f of friends) if (link) safe("match link", () => link.openHost(f.link));
    // while it is on: Rocket League closed (our plugin silent half a minute) = it did not happen
    let gone = 0;
    run.watch = setInterval(() => {
      if (friend.qRun !== run) return clearInterval(run.watch);
      const st = game.pluginStatus();
      gone = st && st.alive ? 0 : gone + 1;
      if (gone < 6) return;
      clearInterval(run.watch);
      friend.qRun = null;
      friend.q = null;
      report("failed", { why: "closed" });
      pushView();
    }, 5000);
    if (run.watch && typeof run.watch.unref === "function") run.watch.unref();
  }

  /** a friends' match of the host's queue where another friend's game hosts: our link to it, then we wait for "go" */
  function joinerReady(hostId, b) {
    const d = b.duel;
    const hostName = peerName(entryById(hostId));
    friend.qJoin = { match: b.match, num: M.numOf(b.match), mode: b.mode, team: d.team, link: d.link, cancelled: false };
    if (link) safe("match link", () => link.connect(d.link, Buffer.from(d.key, "hex"), "friend", d.addrs));
    friend.q = { host: hostId, mode: b.mode, since: (friend.q && friend.q.since) || Date.now(), phase: "starting", view: b.view ? { ...b.view, at: Date.now() } : null };
    log.info(`co-op: a ranked ${b.mode}v${b.mode} ${b.match} with friends of ${hostName || "the host"}'s career: we join it`);
    pushView();
    ctx.events.emit("coop:q", { phase: "starting", name: hostName });
    coopMenu(b.mode, false, "ranked");
  }
  /** "go": into the other friend's lobby, through the match's link */
  async function joinFriend(hostId, j) {
    const r = await M.joinMatch(
      { id: j.match, mode: j.mode, team: j.team },
      {
        openJoin: () => (link ? link.openJoin(j.link) : Promise.resolve(false)),
        bmSend,
        status: () => game.pluginStatus(),
        cancelled: () => j.cancelled || friend.qJoin !== j,
        num: j.num,
        freeplay: freeplayAfter(),
      }
    );
    if (friend.qJoin !== j) return;
    if (!r.ok) {
      friend.qJoin = null;
      friend.q = null;
      if (link) safe("match link", () => link.forget(j.link));
      log.warn(`co-op: could not join the friends' match ${j.match}: ${r.why}`);
      tell(hostId, "q:run", { match: j.match, kind: "failed", why: r.why });
      pushView();
      return;
    }
    if (friend.q) friend.q.phase = "playing";
    tell(hostId, "q:run", { match: j.match, kind: "joined", name: r.name || "" });
    toFront("game", "friends' match");
    pushView();
  }

  /** our menu in Rocket League for a co-op match (pause and end screen), on every PC: the friends' plugins never got
   *  its settings (only the host had the end menu). canSearch: the host searches again from the end screen.
   *  hosting: the match runs in our own game, where Rocket League shows no quick chat of its own: ours, as in every
   *  other ranked match (it was missing here). A friend's game is an online match: ours stays out of it. */
  function coopMenu(mode, canSearch, kind, label, match, hosting) {
    const bm = bmSvc();
    const de = lang() === "de";
    const career = kind === "career";
    // the user's "our menu in Rocket League" setting (car-presets) is honoured: off, only the quick chat is sent
    const menuOn = !(bm && typeof bm.gameMenuOn === "function") || safe("game menu setting", () => bm.gameMenuOn(), true);
    // search again from the game: ranked only, and only with ranked's "next match in the game" on
    const rk = ctx.services.has("ranked") ? safe("ranked", () => ctx.services.get("ranked"), null) : null;
    const nextOn = !!(rk && typeof rk.nextOn === "function" && safe("ranked nextOn", () => rk.nextOn(), false));
    const quick = hosting && !career && rk && typeof rk.quickChat === "function" ? safe("ranked quickChat", () => rk.quickChat(require("crypto").randomBytes(16).toString("hex")), null) : null;
    // the names with clan tags (clan-tag plugin) when the match brought them; the queue's own matches bring none
    const clans = menuOn && !career && !!match && !!match.playerName && ctx.services.has("clan-tag");
    const clan = clans ? { playerName: match.playerName, clanNames: match.clanNames, clanScored: match.clanScored, clanChat: ctx.services.get("clan-tag").chatEnabled() } : null;
    const cmd = M.menuCommand({ on: menuOn, mode, career, label, canSearch: canSearch && nextOn, quick, clan, lang: de ? "de" : "en", me: nameNow(), end: /** @type {any} */ (globalThis).__rlcIngameHost ? false : undefined });
    if (!cmd) return;
    if (clans) bmSend({cmd:"team-names",blue:match.blueName || (de?"Blau":"Blue"),orange:match.orangeName || "Orange"});
    bmSend(cmd);
  }

  /** a mate's rank in the party's mode, from ranked (useMateInfo): { mmr, tier, div } or nothing */
  let mateInfo = null;
  const rankOf = (pid) => {
    if (!mateInfo || pid == null) return {};
    return safe("mate info", () => mateInfo(Number(pid), host.mode), null) || {};
  };
  /** what the friends of the party see of it (sent on every change) */
  function partyTo(id, extra) {
    const s = state();
    const u = isCareer(s) ? userOf(s) : null;
    const mates = [{ name: (u && u.name) || data().name || "", game: "ready", host: true, you: false, ...rankOf(u && u.id) }];
    for (const m of host.members) {
      const e = entryById(m);
      if (e) mates.push({ name: peerName(e), game: (host.game.get(m) || {}).state || "off", you: m === id, host: false, ready: host.ready.get(m) || "ready", ...rankOf(pidHere(e)) });
    }
    const e0 = entryById(id);
    // packed small: it travels over the direct link (one packet), not only over the slow relays
    const view = host.view ? P.packView({ ...host.view, age: Date.now() - host.viewAt, you: e0 ? pidHere(e0) : null }) : null;
    tell(id, "party:state", { mode: host.mode, kind: host.kind, phase: host.phase, mates, view, ...(extra || {}) });
  }
  const partyToAll = () => host.members.forEach((id) => partyTo(id));

  function hostGot(l, type, b) {
    const id = l.entry.id;
    const pid = pidHere(l.entry);
    const name = peerName(l.entry);
    if (type === "party:answer") {
      const inv = host.invited.get(id);
      host.invited.delete(id);
      if (b.yes && !inv && !host.members.has(id)) {
        // a yes to an invite this hub never made (an old one the relays delivered late, from before our restart):
        // the friend now thinks they are in our party. Tell them it is closed, so our real invite reaches them
        log.info(`co-op: ${name || "a friend"} answered an old invite: their side is told the party is closed`);
        partyTo(id, { closed: true });
        return;
      }
      if (!b.yes || !inv) {
        if (!b.yes) ctx.ui.push("party", { kind: "declined", name });
        return;
      }
      if (inv.living && elsewhere()) return void partyTo(id, { closed: true });
      // we host now: out of a party we were in as a friend (one party at a time)
      if (friend.party && friend.party !== id) leaveFriendParty();
      host.members.add(id);
      host.mode = inv.mode;
      if (inv.kind) host.kind = inv.kind;
      if (inv.kind === "career" && !inv.living) remember(id, true);
      ctx.events.emit("coop:party", { kind: "join", id, playerId: pid, mode: inv.mode, for: inv.kind || "ranked" });
      sendYou(l.entry);
      if (!inv.living) ctx.ui.push("party", { kind: "join", name });
      partyToAll();
    } else if (type === "party:leave") {
      // on purpose: forgotten; the friend's hub restarted: kept, and they are invited back in a moment
      if (b.why === "restart") {
        host.invited.delete(id); // the invite of before their restart: a new one can go out at once
        setTimeout(() => safe("rejoin", () => rejoin(id)), 2000);
      }
      else remember(id, false);
      if (!host.members.delete(id)) return;
      host.game.delete(id);
      host.ready.delete(id);
      ctx.events.emit("coop:party", { kind: "leave", id, playerId: pid });
      ctx.ui.push("party", { kind: "leave", name });
      if (host.match && host.match.friends.some((f) => f.id === id)) host.match.failed.set(id, "left");
      partyToAll();
    } else if (type === "party:game") {
      host.game.set(id, { state: b.state, why: b.why });
      ctx.events.emit("coop:party", { kind: "game", id, playerId: pid, state: b.state });
      ctx.ui.push("party", { kind: "game" });
      partyToAll();
    } else if (type === "q:run") {
      // a friend's own match from our queue, played on their PC: its steps, why it was not played, its result
      ctx.events.emit("coop:queue-run", { ...b, id, playerId: pid, name });
    } else if (type === "q:enter" || type === "q:leave") {
      // the shared queue: a friend of the career searches ranked on their own (ranked matches them, maybe with us)
      if (!host.members.has(id)) return type === "q:enter" ? tell(id, "q:state", { phase: "idle", mode: b.mode, why: "party" }) : undefined;
      if (type === "q:enter") {
        host.game.set(id, { state: b.game, why: "" });
        log.info(`co-op: ${name || "a friend"} searches ranked ${b.mode}v${b.mode} on their own`);
      }
      ctx.events.emit("coop:queue", { action: type === "q:enter" ? "enter" : "leave", id, playerId: pid, name, mode: b.mode, game: b.game });
    } else if (type === "party:ready") {
      if (!host.members.has(id)) return;
      host.ready.set(id, b.state);
      partyToAll();
      pushView();
      safe("header", () => ctx.ui.push("faces", {}));
    } else if (type === "train:block") {
      trainFromFriend(l.entry, b);
    } else if (type === "match:joined") {
      if (host.match && host.match.id === b.match) {
        host.match.joined.set(id, { name: b.name });
        // in the match now: its scoreboard (again, should the first one have been lost on the way)
        if (host.match.boardSent) {
          host.match.boardSent.delete(id);
          hostBoard(host.match);
        }
        if (host.match.titleLines) {
          host.match.friendTitles.set(id, { name: b.name, line: b.title || null, look: b.look || null });
          hostTitles(host.match);
        }
      }
    } else if (type === "match:failed") {
      if (host.match && host.match.id === b.match) host.match.failed.set(id, b.why || "join");
      rlJoinLines(`${name || "a friend"}'s failed join`);
    }
  }

  function friendGot(l, type, b) {
    const id = l.entry.id;
    const hostName = peerName(l.entry);
    if (type === "party:invite") {
      // in it already: the host asks again (it lost us, e.g. its hub restarted): yes again, so both sides agree
      if (friend.party === id) {
        tell(id, "party:answer", { yes: true });
        sayGame();
        return;
      }
      // a match of the career we live in (together): in at once, nobody is asked again
      const tg = b.living && b.kind === "career" && ctx.services.has("together") ? ctx.services.get("together") : null;
      // not there yet (their world is on its way): the host asks again in a moment
      if (b.living && !(tg && tg.livesWith(id))) return;
      if (tg) {
        if (friend.match || host.match || elsewhere()) return;
        joinParty(id, { mode: b.mode, kind: "career", host: b.host || hostName, career: b.career });
        friend.seat = id;
        pushView();
        return;
      }
      // the career party we were in, back (the host's career is open again, or a hub restarted): in at once
      if (b.rejoin && b.kind === "career" && data().rejoin && data().rejoin[id] && !friend.party && !host.members.size && !host.match) {
        log.info(`co-op: back in ${hostName}'s career party`);
        joinParty(id, { mode: b.mode, kind: "career", host: b.host || hostName, career: b.career });
        ctx.ui.push("party", { kind: "rejoined", name: b.host || hostName });
        pushView();
        return;
      }
      friend.invites.set(id, { mode: b.mode, kind: b.kind, host: b.host || hostName, career: b.career, at: Date.now() });
      ctx.ui.push("invite", { id, mode: b.mode, kind: b.kind, host: b.host || hostName });
      pushView();
    } else if (type === "party:state") {
      if (friend.party !== id) {
        // the host has us in their party, but we are not in it (our hub restarted): out, so neither side waits
        if (!b.closed && !b.kicked) tell(id, "party:leave", { why: "restart" });
        return;
      }
      if (b.kicked || b.closed) {
        if (b.kicked && data().rejoin && data().rejoin[id]) {
          delete data().rejoin[id];
          save();
        }
        friend.party = null;
        friend.state = null;
        friend.q = null;
        ctx.ui.push("party", { kind: b.kicked ? "kicked" : "closed", name: hostName });
      } else {
        friend.state = b;
        // the view's birth on our clock (its age came with it): the guest screen's search clock and countdown
        if (b.view) b.view.at = Date.now() - (Number(b.view.age) || 0);
      }
      pushView();
    } else if (type === "match:join") {
      if (friend.party !== id) return;
      // a new start of the same match (ranked "start again" after a failure keeps its id): it is not over any more
      friend.done.delete(b.match);
      joinNow(l, b);
    } else if (type === "train:got") {
      if (friend.party !== id) return;
      friend.train = { ...b, host: hostName, at: Date.now() };
      // in Rocket League, where the training happened
      const de = lang() === "de";
      const line = b.xp > 0 ? (de ? `Fuer deinen Spieler bei ${hostName}` : `For your player in ${hostName}'s career`) + (b.up ? (de ? `: Rating ${b.rating}!` : `: rated ${b.rating} now!`) : "") : de ? "Tageslimit erreicht: morgen wieder" : "Daily limit reached: again tomorrow";
      bmSend({ cmd: "training-toast", title: b.xp > 0 ? `+${b.xp} XP` : de ? "TAGESLIMIT" : "DAILY LIMIT", line });
      pushView();
    } else if (type === "q:match") {
      // nobody of the host's career found in time: our own match, hosted here with bots (the host counts it)
      if (friend.party !== id) return;
      if (friend.qRun) return tell(id, "q:run", { match: b.match, kind: "failed", why: "busy" });
      if (b.duel && b.duel.role === "join") return joinerReady(id, b);
      runOwnMatch(id, b).catch((e) => {
        log.error("co-op: own ranked match:", e);
        friend.qRun = null;
        tell(id, "q:run", { match: b.match, kind: "failed", why: "error" });
      });
    } else if (type === "q:go") {
      // the server's lobby is open: we join it over the match's link (or the match is off)
      if (friend.party !== id) return;
      const j = friend.qJoin;
      if (!j || j.match !== b.match) return;
      if (b.stop) {
        j.cancelled = true;
        bmSend({ cmd: "coop", action: "stop", match: j.num });
        return;
      }
      joinFriend(id, j).catch((e) => {
        log.error("co-op: joining a friend's match:", e);
        tell(id, "q:run", { match: j.match, kind: "failed", why: "error" });
      });
    } else if (type === "q:peer") {
      // a friend who joins our match: in, or not
      if (friend.party !== id) return;
      const run = friend.qRun;
      if (!run || run.id !== b.match) return;
      const f = (run.friends || []).find((x) => x.pid === b.pid);
      if (!f) return;
      if (b.joined) run.joined.set(f.id, { name: b.name || f.name });
      else run.failed.set(f.id, b.why || "join");
    } else if (type === "q:state") {
      // our search in the host's shared queue
      if (friend.party !== id) return;
      if (b.phase === "idle") {
        if (friend.q && b.why) log.info(`co-op: the search in ${hostName}'s career ended (${b.why})`);
        friend.q = null;
      } else friend.q = { host: id, mode: b.mode, since: (friend.q && friend.q.since) || Date.now(), phase: b.phase, view: b.view ? { ...b.view, at: Date.now() - (Number(b.view.age) || 0) } : null };
      // ranked's screen follows it (its window hears its own plugin only)
      ctx.events.emit("coop:q", { phase: b.phase, why: b.why || "", name: hostName });
      pushView();
    } else if (type === "party:wait") {
      if (friend.party !== id) return;
      ctx.ui.push("party", { kind: "wait", name: hostName });
    } else if (type === "match:prepare") {
      // a career match together starts: our Rocket League opens (the hub's way) unless it is ready
      if (friend.party !== id) return;
      if (!b.again) log.info(`co-op: ${hostName}'s career match is about to start${b.label ? ` (${b.label})` : ""}: getting the game ready`);
      if (!b.again) ctx.ui.push("party", { kind: "prepare", label: b.label || "", name: hostName });
      // the host waits for our "ready": said now in any case. It hears only what changes, and a hub that started again
      // since (an update) has forgotten the last one: it waited for a game that stood here open
      const st = game.pluginStatus();
      if (!friend.preparing && st && st.alive) friend.game = { state: P.gameState(st, false), why: "" };
      if (friend.game.state !== "ready" && !friend.preparing) prepareFriendGame().catch((e) => log.warn("co-op: game: " + (e && e.message)));
      sayGame();
    } else if (type === "match:stage") {
      if (friend.done.has(b.match)) return;
      if (friend.match && friend.match.id === b.match) friend.match.stage = b.stage;
      else friend.match = { id: b.match, num: M.numOf(b.match), stage: b.stage, cancelled: false, why: "" };
      pushView();
    } else if (type === "match:board") {
      // the host's scoreboard in our Rocket League too (car-presets checks it and takes the crests from our game)
      if (friend.party !== id || friend.done.has(b.match)) return;
      const bm = bmSvc();
      if (bm && typeof bm.showHostBoard === "function") safe("host board", () => bm.showHostBoard({ profile: b.board, logos: b.logos, people: b.people }), false);
    } else if (type === "match:titles") {
      if (friend.party !== id) return;
      const T = titlesSvc();
      if (!T) return;
      const own = safe("own title", () => T.ownLine(), null);
      const lines = b.lines.filter((l) => !l.startsWith("@you\t"));
      if (own) lines.push(`@you\t${own}`);
      if (safe("friend titles", () => T.writeLines(lines), false)) log.info(`co-op: ${lines.length} title(s) of the match written`);
      // our plugin's rows: everybody's title held in place, effects included, and ours as "@you"
      if (typeof T.sendLooks === "function") {
        const mine = typeof T.ownLook === "function" ? safe("own look", () => T.ownLook(), null) : null;
        safe("friend looks", () => T.sendLooks([...(mine ? [{ key: "@you", ...mine }] : []), ...(b.looks || []).filter((x) => x.key !== "@you")], "co-op match"));
      }
    } else if (type === "match:over") {
      endedHere(b.match);
      if (friend.match && friend.match.id === b.match) {
        friend.match.cancelled = true;
        friend.match.why = b.why || "";
        bmSend({ cmd: "coop", action: "stop", match: friend.match.num });
      }
      ctx.ui.push("party", { kind: "over", why: b.why });
      friend.match = null;
      pushView();
    } else if (type === "career:you") {
      // the friend's own path in the host's career: kept with the pairing (shown while the host is offline too)
      const had = (peerOf(l.entry) || {}).path;
      setPeer(l.entry, { path: b });
      save();
      if (had && had.last && b.last && b.last[0] && (!had.last[0] || had.last[0].date !== b.last[0].date)) ctx.ui.push("career", { host: hostName, last: b.last[0], team: b.team && b.team.name });
      pushView();
    } else if (type === "match:result") {
      endedHere(b.match);
      if (friend.qJoin && friend.qJoin.match === b.match) {
        if (link) safe("match link", () => link.forget(friend.qJoin.link));
        friend.qJoin = null;
      }
      friend.result = { ...b, host: hostName, at: Date.now() };
      // the end screen's notice again, now with our result in it
      flow.phase = "";
      // ranked counts it in our own save too (the game was ours as much as the host's)
      ctx.events.emit("coop:friend-result", { ...b, host: hostName, pair: id });
      friend.match = null;
      bmSend({ cmd: "coop", action: "stop", match: M.numOf(b.match) });
      ctx.ui.push("result", friend.result);
      pushView();
    }
  }

  // ---- the friend's side

  /**
   * The friend's part of the co-op flow (the owner: "everyone sees the search and the opponents, everyone is put into
   * the game, everyone has the end menu"): the host searches -> our hub comes to the front with the guest screen
   * (ranked shows it from friendParty().view) and our game shows the search under its scoreboard; found -> the
   * opponents there too; the kickoff -> our Rocket League to the front; the result -> "waiting for the host" on our
   * end screen. Each step once.
   */
  const flow = { phase: "", stage: "", party: null };
  function nextNotice(stage, extra) {
    safe("next notice", () => bmSend({ cmd: "next-match", stage, ...(extra || {}) }));
  }
  // ---- our own search in the host's shared queue, in Rocket League: "Searching" with its clock, "Match found", and
  // after the match on its end screen the result and the hold to search again (the keys the player chose), which
  // queues the next search right from the game, no hub in between
  const qflow = { phase: "", offer: 0, taken: 0, mode: 2 };
  function queueFlow() {
    const q = friend.q;
    const de = lang() === "de";
    const hostName = peerName(entryById(friend.party)) || "Host";
    if (q) {
      qflow.mode = q.mode;
      qflow.offer = 0;
      const key = q.phase + (q.view ? ":view" : "");
      if (key === qflow.phase) return true;
      qflow.phase = key;
      const title = `RANKED ${q.mode}V${q.mode}`;
      if (q.phase === "searching") {
        const sub = q.view ? (de ? `Match mit ${hostName}: die Suche läuft bei ${hostName}` : `A match with ${hostName}: ${hostName}'s search is on`) : de ? `Suche in der Karriere von ${hostName}` : `Searching in ${hostName}'s career`;
        nextNotice("search", { title, sub, mode: q.mode, waitMs: 40000 });
      } else if (q.phase === "found") {
        const names = q.view ? q.view.opps.map((o) => o.name).filter(Boolean).join(" & ") : "";
        nextNotice("found", { title, head: de ? "Match gefunden" : "Match found", sub: names ? `vs ${names}` : "", mode: q.mode });
      } else nextNotice("off");
      return true;
    }
    if (qflow.phase && qflow.phase !== "idle") {
      // a search just ended: after a played match, its end screen offers the next one
      qflow.phase = "idle";
      const g = game.pluginStatus();
      const r = friend.result && Date.now() - (Number(friend.result.at) || 0) < 3 * 60 * 1000 ? friend.result : null;
      if (r && g && g.alive && g.over === true) {
        qflow.offer = Date.now();
        const verdict = r.won ? (de ? "SIEG" : "WIN") : de ? "NIEDERLAGE" : "LOSS";
        const sc = Array.isArray(r.score) ? ` ${r.score[0]}:${r.score[1]}${r.ot ? (de ? " n.V." : " OT") : ""}` : "";
        const mm = r.mmr && Number.isFinite(Number(r.mmr.delta)) ? ` · ${r.mmr.delta >= 0 ? "+" : ""}${Math.round(r.mmr.delta)} MMR` : "";
        nextNotice("offer", { title: `RANKED ${qflow.mode}V${qflow.mode}`, head: `${verdict}${sc}${mm}`, sub: de ? `In der Karriere von ${hostName}` : `In ${hostName}'s career`, mode: qflow.mode });
        return true;
      }
      nextNotice("off");
    }
    if (qflow.offer && Date.now() - qflow.offer > 2 * 60 * 1000) {
      qflow.offer = 0;
      nextNotice("off");
    }
    return !!qflow.offer;
  }
  // the hold on the end screen: the next search of our own, in the same mode
  ctx.events.on("bm:next-match", (ev) =>
    safe("queue again", () => {
      if (!ev || ev.action !== "queue" || !qflow.offer) return;
      qflow.offer = 0;
      // ranked hears the same hold: it leaves it to us while this is fresh (queueOffer)
      qflow.taken = Date.now();
      const mode = Number(ev.mode) || qflow.mode;
      if (!friend.party || friend.match) return nextNotice("off");
      friend.q = { host: friend.party, mode, since: Date.now(), phase: "searching", view: null };
      if (friend.game.state !== "ready" && !friend.preparing) prepareFriendGame().catch(() => {});
      tell(friend.party, "q:enter", { mode, game: friend.game.state });
      log.info(`co-op: searching ${mode}v${mode} again from Rocket League`);
      pushView();
      safe("friend flow", () => friendFlow());
    })
  );

  function friendFlow() {
    if (!friend.party) {
      if (flow.party) nextNotice("off");
      flow.party = null;
      flow.phase = flow.stage = "";
      qflow.phase = "";
      qflow.offer = 0;
      return;
    }
    // our own search in the host's queue: its notices in the game come first
    if (queueFlow()) return;
    if (flow.party !== friend.party) {
      flow.party = friend.party;
      flow.phase = flow.stage = "";
    }
    const st = friend.state || {};
    if (st.kind === "career") return; // a career match has the career's own screens
    const hostName = peerName(entryById(friend.party)) || "Host";
    const de = lang() === "de";
    const mode = st.mode === 3 ? 3 : 2;
    const title = `RANKED ${mode}V${mode} · CO-OP`;
    const ph = st.phase || "idle";
    if (ph !== flow.phase) {
      const was = flow.phase;
      flow.phase = ph;
      if (ph === "searching") {
        toFront("hub", "co-op: the host searches");
        nextNotice("search", { title, sub: de ? `${hostName} sucht ein Match` : `${hostName} is looking for a match`, mode, waitMs: st.view ? st.view.wait : 6000 });
      } else if (ph === "found") {
        const names = st.view ? st.view.opps.map((o) => o.name).filter(Boolean).join(" & ") : "";
        nextNotice("found", { title, head: de ? "Match gefunden" : "Match found", sub: names ? `vs ${names}` : "", mode });
      } else if (ph === "starting" || ph === "playing") nextNotice("off");
      else if (ph === "result" || (ph === "idle" && (was === "searching" || was === "found"))) {
        // on the end screen of the match: the result, and who searches the next one
        const g = game.pluginStatus();
        const onEnd = g && g.alive && g.over === true;
        const r = ph === "result" ? friend.result : null; // after a search that was left: no old result
        const verdict = r ? (r.won ? (de ? "SIEG" : "WIN") : de ? "NIEDERLAGE" : "LOSS") : "";
        const sc = r && Array.isArray(r.score) ? ` ${r.score[0]}:${r.score[1]}${r.ot ? (de ? " n.V." : " OT") : ""}` : "";
        const mm = r && r.mmr && Number.isFinite(Number(r.mmr.delta)) ? ` · ${r.mmr.delta >= 0 ? "+" : ""}${Math.round(r.mmr.delta)} MMR` : "";
        if (onEnd) nextNotice("wait", { title, head: r ? `${verdict}${sc}${mm}` : "", sub: de ? `Warte auf ${hostName}: die Suche startet bei ${hostName}` : `Waiting for ${hostName}: ${hostName} starts the search`, mode });
        else nextNotice("off");
      } else if (ph === "idle") nextNotice("off");
    }
    const stage = friend.match ? friend.match.stage : "";
    if (stage !== flow.stage) {
      flow.stage = stage;
      if (stage === "kickoff") toFront("game", "co-op kickoff");
    }
  }

  /** a host's match is over here: its late stage messages are ignored (the last few are kept) */
  function endedHere(id) {
    if (typeof id !== "string" || !id) return;
    friend.done.add(id);
    if (friend.done.size > 20) friend.done.delete(friend.done.values().next().value);
  }

  /** the friend's Rocket League: opened by the hub when they join a party, its state sent to the host */
  async function prepareFriendGame() {
    if (friend.preparing) return;
    friend.preparing = true;
    setGame("starting", "");
    try {
      const r = await game.prepare("friend", say, () => !friend.party);
      if (!friend.party) return;
      setGame(r.ok ? P.gameState(game.pluginStatus(), false) : "failed", r.ok ? "" : r.why || "");
    } finally {
      friend.preparing = false;
    }
  }
  function setGame(st, why) {
    if (friend.game.state === st && friend.game.why === why) return;
    friend.game = { state: st, why };
    sayGame();
    pushView();
  }
  /** our Rocket League's state to the host: on every change (setGame), and whenever the host may not know it (a party
   *  just joined, their hub started again, a match about to start) */
  function sayGame() {
    if (friend.party) tell(friend.party, "party:game", friend.game);
  }
  const rlLook = { at: 0, open: false, busy: false };
  // while in a party: the game's state follows the plugin (closed, back in the menu, in a match)
  const gameWatch = setInterval(
    () =>
      safe("game watch", () => {
        if (!friend.party || friend.preparing) return;
        const st = game.pluginStatus();
        if (P.stillFailed(friend.game.state, st)) return;
        if (st && st.alive) {
          rlLook.open = false;
          return setGame(P.gameState(st, false), "");
        }
        // our plugin is silent: is the game open all the same? (asked at most every 10 s: tasklist is not free)
        const now = Date.now();
        if (now - rlLook.at >= 10000 && !rlLook.busy) {
          rlLook.busy = true;
          game
            .running("RocketLeague.exe")
            .then((open) => (rlLook.open = open === true), () => (rlLook.open = false))
            .finally(() => {
              rlLook.at = Date.now();
              rlLook.busy = false;
              if (friend.party && !friend.preparing && friend.game.state !== "failed") setGame(P.gameState(game.pluginStatus(), false, rlLook.open), "");
            });
        }
        // the last look counts only while it is fresh (an old one told a fine game to close: a map load without heartbeat)
        setGame(P.gameState(st, false, rlLook.open && Date.now() - rlLook.at < 15000), "");
      }),
    3000
  );
  gameWatch.unref && gameWatch.unref();

  /** before a co-op match: the game runs BoostHub's current plugin (Keep RL Open never closes the game, so an update
   *  would otherwise wait forever and host and friend run different plugins). Swapped in the menu, in a second. */
  async function freshPlugin() {
    const svc = bmSvc();
    if (!svc || typeof svc.installNow !== "function") return;
    try {
      const st = await svc.installNow();
      if (st && st.dll && !st.same) log.warn("co-op: the game still runs an older BoostHub plugin" + (st.last && st.last.why ? ` (${st.last.why})` : ""));
    } catch (e) {
      log.warn("co-op: plugin check: " + ((e && e.message) || e));
    }
  }

  /**
   * Rocket League's own log about a join (Launch.log: the login request with its options, the host's check
   * "AllowPlayerLogin", failures): written into our log when a join fails, on both sides, so one report shows what
   * the game said (champ's "Password does not match" had no trace in our logs).
   */
  function rlJoinLines(why) {
    try {
      const fs = require("fs");
      const path = require("path");
      const os = require("os");
      const file = path.join(os.homedir(), "Documents", "My Games", "Rocket League", "TAGame", "Logs", "Launch.log");
      const st = fs.statSync(file);
      const size = Math.min(st.size, 512 * 1024);
      const fd = fs.openSync(file, "r");
      const buf = Buffer.alloc(size);
      fs.readSync(fd, buf, 0, size, st.size - size);
      fs.closeSync(fd);
      const keep = /Login request|Join request|AllowPlayerLogin|PreLogin|assword|Failure|NetworkError|Pending ?Connection|ConnectionLost|Browse: .*Lan/i;
      const noise = /RPC Error|AuthPlatform|AuthEpic|AuthPsyNet|PsyNet/;
      const lines = buf.toString("utf8").split(/\r?\n/).filter((x) => keep.test(x) && !noise.test(x)).slice(-12);
      log.info(`co-op: Rocket League's own log on ${why}: ${lines.length ? "" : "nothing about it"}`);
      for (const x of lines) log.info("  RL: " + x.slice(0, 300));
    } catch (e) {
      log.info(`co-op: Rocket League's own log not readable (${(e && e.code) || e})`);
    }
  }

  async function joinNow(l, b) {
    log.info(`co-op: the host's lobby for ${b.match} is open: joining`);
    const m = { id: b.match, num: M.numOf(b.match), stage: "joining", cancelled: false, why: "" };
    friend.match = m;
    pushView();
    await freshPlugin();
    // our menu in Rocket League for this match: the pause box and the end screen (the host searches again)
    coopMenu(b.mode, false, b.kind, b.label,b);
    const r = await M.joinMatch({ id: b.match, mode: b.mode, team: b.team }, {
      num: m.num,
      freeplay: freeplayAfter(),
      openJoin: () => (link ? link.openJoin(l.entry.id.slice(0, 12)) : Promise.resolve(false)),
      bmSend,
      status: () => game.pluginStatus(),
      cancelled: () => m.cancelled || friend.match !== m,
    });
    if (friend.match !== m) return;
    log.info(`co-op: join ${b.match}: ${r.ok ? `in the host's match as ${r.name || "?"}` : `failed (${r.why})`}`);
    if (r.ok) {
      m.stage = "joined";
      const T = titlesSvc();
      tell(l.entry.id, "match:joined", { match: b.match, name: r.name || "", title: (T && safe("own title", () => T.ownLine(), null)) || null, look: (T && typeof T.ownLook === "function" && safe("own look", () => T.ownLook(), null)) || null });
    } else {
      m.why = r.why || "join";
      tell(l.entry.id, "match:failed", { match: b.match, why: m.why });
      log.warn(`co-op: could not join ${b.match}: ${m.why}`);
      rlJoinLines("the failed join");
    }
    pushView();
  }

  /** in a party we chose ourselves (ranked, a friend's own career): a career lived in together never takes us out of it */
  function elsewhere() {
    if (friend.party && friend.party !== friend.seat) return true;
    return host.members.size > 0 && (host.kind !== "career" || [...host.members].some((m) => !host.seated.has(m)));
  }

  /** as a friend: into a host's party (our answer yes); a career party is remembered, to come back to it */
  function joinParty(id, inv) {
    tell(id, "party:answer", { yes: true });
    if (friend.party && friend.party !== id) leaveFriendParty();
    // one party at a time: ours ends when we join someone else's
    if (host.members.size) closeOwnParty();
    friend.party = id;
    friend.state = { mode: inv.mode, kind: inv.kind || "ranked", phase: "idle", mates: [], kicked: false, closed: false };
    sayGame();
    friend.result = null;
    if (inv.kind === "career") {
      data().rejoin = { ...(data().rejoin || {}), [id]: Date.now() };
      save();
    }
    // a ranked party plays at once: Rocket League gets ready now. A career party waits for the host's next match.
    if (inv.kind !== "career") prepareFriendGame().catch((e) => log.warn("co-op: game: " + (e && e.message)));
  }

  /** as a friend: out of the party we are in (we say so to its host). Leaving on purpose forgets a career party;
   *  "restart": our hub forgot the party, the host keeps it (and invites us back) */
  function leaveFriendParty(why) {
    if (!friend.party) return;
    tell(friend.party, "party:leave", { why: why === "restart" ? "restart" : "left" });
    if (why !== "restart" && data().rejoin && data().rejoin[friend.party]) {
      delete data().rejoin[friend.party];
      save();
    }
    if (friend.match) bmSend({ cmd: "coop", action: "stop", match: friend.match.num });
    friend.party = null;
    friend.state = null;
    friend.q = null;
    friend.match = null;
  }
  /** host: the career party remembered in the career (who was in it, until they leave on purpose) */
  function remember(id, yes) {
    const s = state();
    if (!isCareer(s)) return;
    const box = store.get(s);
    const list = Array.isArray(box.party) ? box.party.filter((x) => x !== id) : [];
    if (yes) list.push(id);
    box.party = list.slice(-2);
    try {
      ctx.game.save();
    } catch (e) {
      /* saved with the game's next save */
    }
  }
  /** host: a friend of the remembered career party, online and not in it: invited back (they take it at once) */
  function rejoin(id) {
    const s = state();
    if (!isCareer(s) || friend.party || host.match) return false;
    const box = store.get(s);
    if (!Array.isArray(box.party) || !box.party.includes(id)) return false;
    if (host.members.has(id) || host.invited.has(id) || host.members.size >= CAREER_PARTY) return false;
    // a ranked party on now: not turned into a career party by a friend coming back
    if (host.members.size && host.kind !== "career") return false;
    const e = entryById(id);
    const l = lineOf(id);
    if (!e || !l || !l.ch.online || pidHere(e) == null) return false;
    const u = userOf(s);
    host.invited.set(id, { mode: 3, kind: "career", at: Date.now() });
    tell(id, "party:invite", { mode: 3, kind: "career", host: (u && u.name) || "", career: careerName(s), rejoin: true });
    log.info(`co-op: ${peerName(e)} is invited back into the career party`);
    return true;
  }
  const rejoinAll = () => {
    const s = state();
    if (!isCareer(s)) return;
    const box = store.get(s);
    for (const id of Array.isArray(box.party) ? box.party : []) safe("rejoin", () => rejoin(id));
  };

  /** as a host: our own party ends (we join someone else's); its friends hear it is closed */
  function closeOwnParty() {
    for (const m of [...host.members]) {
      partyTo(m, { closed: true });
      host.members.delete(m);
      host.game.delete(m);
      const e = entryById(m);
      ctx.events.emit("coop:party", { kind: "leave", id: m, playerId: e ? pidHere(e) : null });
    }
    host.invited.clear();
    host.phase = "idle";
  }

  ctx.actions.register(
    "answer",
    (q) => {
      const id = q && q.id;
      const inv = friend.invites.get(id);
      if (!inv) return { ok: false, error: "gone" };
      friend.invites.delete(id);
      const yes = !!(q && q.yes);
      if (yes && host.match) return { ok: false, error: "busy" };
      if (yes) joinParty(id, inv);
      else tell(id, "party:answer", { yes: false });
      pushView();
      return { ok: true };
    },
    { duringMatch: true }
  );
  ctx.actions.register(
    "partyLeave",
    () => {
      if (!friend.party) return { ok: true };
      leaveFriendParty();
      pushView();
      return { ok: true };
    },
    { duringMatch: true }
  );
  /** "try again" after the game could not be opened */
  ctx.actions.register("gameRetry", () => {
    if (!friend.party) return { ok: false };
    friend.game = { state: "off", why: "" };
    prepareFriendGame().catch(() => {});
    return { ok: true };
  });
  ctx.actions.register("resultSeen", () => {
    friend.result = null;
    pushView();
    return { ok: true };
  }, { duringMatch: true });

  // ---- the host's side: the match

  async function startMatch(m) {
    if (host.match) return { ok: false, why: "busy" };
    const run = { ...m, num: M.numOf(m.id), cancelled: false, joined: new Map(), failed: new Map(), stage: "game", names: null };
    // the title lines of the host's career for this match (the host and the bots who are career players)
    const T0 = titlesSvc();
    run.titleLines = T0 ? safe("title lines", () => T0.linesFor(Array.isArray(m.pids) ? m.pids : []), []) : null;
    run.friendTitles = new Map(); // friend id -> { name, line }
    run.titleSent = new Map(); // friend id -> the lines last sent
    run.at = Date.now();
    run.boardSent = new Map(); // friend id -> the scoreboard last sent
    if (run.titleLines) hostTitles(run);
    hostBoard(run);
    host.match = run;
    host.phase = "starting";
    partyToAll();
    log.info(`co-op: start of ${run.id} (${run.mode}v${run.mode}, with ${run.friends.map((f) => f.name).join(", ")}, ${run.cars.length} bots, plugin match ${run.num})`);
    const stage = (st, info) => {
      if (info && info.msg && info.msg !== run.lastMsg) {
        run.lastMsg = info.msg;
        log.info(`co-op: ${run.id} ${st}: ${info.msg}`);
      }
      if (st !== run.stage || !run.logged) {
        run.logged = true;
        log.info(`co-op: ${run.id} -> ${st}`);
        run.stage = st;
        for (const f of run.friends) tell(f.id, "match:stage", { match: run.id, stage: st });
        if (run.titleLines) hostTitles(run);
        hostBoard(run);
        // the kickoff: everyone into the game (the friends' hubs do the same on this stage)
        if (st === "kickoff") toFront("game", "co-op kickoff");
      }
      ctx.events.emit("coop:stage", { match: run.id, stage: st, msg: (info && info.msg) || "" });
    };
    await freshPlugin();
    // the bots of this match by their names: our plugin still holds the ones of the last career match for a while, and
    // put them on these (a training match had the last opponents in it)
    const named = (team) => run.cars.filter((c) => Number(c.team) === team).map((c) => String(c.name || "").replace(/[;"]/g, " ").trim()).filter(Boolean);
    bmSend({ cmd: "bot-names", match: run.num, mine: named(0), theirs: named(1) });
    if (run.blueName && run.orangeName) bmSend({ cmd: "team-names", blue: run.blueName, orange: run.orangeName });
    coopMenu(run.mode, true, run.kind, run.label, run, true);
    // our own car: the preset from the garage (after freshPlugin: a plugin put in anew has forgotten it)
    const cars = bmSvc();
    if (cars && typeof cars.wearPreset === "function") safe("your preset", () => cars.wearPreset(m.fixture));
    // the link: these friends' game data goes to our Rocket League (we host this one, whoever made the code)
    if (link) for (const f of run.friends) link.openHost(String(f.id).slice(0, 12));
    const r = await M.hostMatch(run, {
      lanLobby: setting("lanLobby") === true,
      freeplay: freeplayAfter(),
      prepare: (sayIt, cancelled) => game.prepare("host", sayIt, cancelled),
      spawnBots: (cars, map) => game.spawnBots(cars, run.num, map),
      reports: (cars) => game.reports(cars),
      bmSend,
      status: () => game.pluginStatus(),
      tell,
      joined: () => run.joined,
      failed: () => run.failed,
      stage,
      cancelled: () => run.cancelled,
      log,
    });
    if (host.match !== run) return { ok: false, why: "cancelled" };
    if (!r.ok) {
      host.match = null;
      host.phase = "idle";
      for (const f of run.friends) tell(f.id, "match:over", { match: run.id, why: r.why });
      partyToAll();
      log.warn(`co-op: the start of ${run.id} was given up: ${r.why}`);
      ctx.events.emit("coop:failed", { match: run.id, why: r.why });
      return r;
    }
    run.names = r.names;
    host.phase = "playing";
    partyToAll();
    // while it is on: Rocket League closed or the hosted match gone without a result = it did not happen
    let gone = 0;
    run.watch = setInterval(
      () =>
        safe("match watch", () => {
          if (host.match !== run) return clearInterval(run.watch);
          const st = game.pluginStatus();
          const c = st.coop && Number(st.coop.match) === run.num ? st.coop : null;
          const lost = !st.alive || !c || c.phase === "left" || c.phase === "failed";
          gone = lost ? gone + 1 : 0;
          if (gone < 5) return; // 10 s: a moment without the status file is no loss (the result may be on its way)
          clearInterval(run.watch);
          host.match = null;
          host.phase = "idle";
          bmSend({ cmd: "coop", action: "stop", match: run.num });
          for (const f of run.friends) tell(f.id, "match:over", { match: run.id, why: "left" });
          partyToAll();
          log.warn(`co-op: ${run.id} ended without a result (${!st.alive ? "Rocket League closed" : (c && c.why) || "the match is gone"})`);
          ctx.events.emit("coop:failed", { match: run.id, why: !st.alive ? "game: closed" : `game: ${(c && c.why) || "left"}` });
        }),
      2000
    );
    run.watch.unref && run.watch.unref();
    log.info(`co-op: ${run.id} is on (${run.friends.map((f) => f.name).join(", ")} with the host)`);
    return { ok: true };
  }

  /** host: give up the start (or the running match: nothing is counted) */
  function cancelHosted(id) {
    const run = host.match;
    if (!run || (id && run.id !== id)) return false;
    run.cancelled = true;
    clearInterval(run.watch);
    host.match = null;
    host.phase = "idle";
    bmSend({ cmd: "coop", action: "stop", match: run.num });
    for (const f of run.friends) tell(f.id, "match:over", { match: run.id, why: "cancelled" });
    partyToAll();
    return true;
  }

  // ---- a career for every player of the team (career-life.js): the calendar, training, the party's pictures

  /** the game's language (the in-game notices are ours to write) */
  function lang() {
    const i18n = safe("lang", () => ctx.game.get("main", "I18N"), null);
    return String((i18n && typeof i18n.getLanguage === "function" && safe("lang", () => i18n.getLanguage(), "en")) || "en").slice(0, 2);
  }

  // the friend: what we are doing (the host's calendar waits for it) and our free play, for our player there
  const lifeWatch = setInterval(
    () =>
      safe("career life", () => {
        if (!friend.party) {
          friend.fp = null;
          friend.readySent = null;
          return;
        }
        const st = game.pluginStatus();
        const now = LIFE.readyOf(st, { inMatch: !!friend.match, away: friend.away });
        if (now !== friend.readySent) {
          friend.readySent = now;
          tell(friend.party, "party:ready", { state: now });
          pushView();
        }
        // training: a career party's free play counts for our player in the host's career
        const rules = TM();
        const kind = (friend.state && friend.state.kind) || "ranked";
        const fpNow = st && st.alive && st.where === "freeplay" && st.freeplay ? { touches: Number(st.freeplay.touches) || 0, activeMs: Number(st.freeplay.activeMs) || 0 } : null;
        if (!rules || kind !== "career" || !fpNow) {
          friend.fp = null;
          return;
        }
        const r = rules.freeplayStep(friend.fp, fpNow);
        friend.fp = r.fp;
        for (const blk of r.blocks) tell(friend.party, "train:block", { minutes: blk.minutes, touches: blk.touches, ok: !!blk.ok });
      }),
    3000
  );
  lifeWatch.unref && lifeWatch.unref();
  ctx.events.on("core:stopping", () => clearInterval(lifeWatch));

  /** the friend: "not ready yet" / "ready" for the party's calendar */
  ctx.actions.register(
    "setReady",
    (q) => {
      friend.away = !(q && q.ready);
      friend.readySent = null; // told at the next look (within 3 s)
      pushView();
      return { ok: true };
    },
    { duringMatch: true }
  );

  /** host: a block of a friend's free play onto their player, within their own daily limit (training's rules) */
  function trainFromFriend(entry, b) {
    const s = state();
    if (!isCareer(s) || !host.members.has(entry.id) || host.kind !== "career") return;
    const pid = pidHere(entry);
    const p = pid != null ? playerOf(s, pid) : null;
    const rules = TM();
    if (!p || !rules) return;
    const scale = trainScale();
    const xp = b.ok ? Math.round(rules.blockXp({ minutes: b.minutes, touches: b.touches, ok: true }, scale)) : 0;
    const cap = Math.round(rules.RULES.dayCap * scale);
    const box = store.get(s);
    box.train = box.train && typeof box.train === "object" ? box.train : {};
    const r = LIFE.room(box.train[pid], s.currentDate, cap);
    const give = Math.min(xp, r.left);
    r.day.xp = (Number(r.day.xp) || 0) + give;
    box.train[pid] = r.day;
    let up = 0;
    if (give > 0) {
      // the game's own numbers for that player: the XP to the next point at their rating, the career's cap
      const xpBar = league("xpBar");
      const was = s.userPlayerId;
      let bar = null;
      try {
        s.userPlayerId = p.id;
        bar = typeof xpBar === "function" ? xpBar(s) : null;
      } catch (e) {
        bar = null;
      } finally {
        s.userPlayerId = was;
      }
      up = LIFE.trainPlayer(p, give, { of: Number(bar && bar.of) || 0, max: Number(bar && bar.max) || 99 });
    }
    tell(entry.id, "train:got", { xp: give, capped: give < xp, day: r.day.xp, cap, rating: Number(p.rating) || 0, up });
    log.info(`co-op: ${p.name} trained in free play: ${b.minutes} min, ${b.touches} touches, ${give} XP${give < xp ? " (daily limit)" : ""}${up ? `, now rated ${p.rating}` : ""}`);
    if (up) {
      ctx.career.remember({ type: "coop.train", text: `${p.name} trained up to ${p.rating} (co-op)`, players: [p.id] });
      safe("path", () => sendYou(entry, true));
    }
    pushView();
  }

  // host: the calendar waits for the party (a friend training, in a match or not ready), the game's own way: its
  // advance is held with the reason it knows ("drill": auto-advance stops, simulate-to waits and tries again)
  if (ctx.hooks.has("league:advance")) {
    ctx.hooks.around(
      "league:advance",
      (next, s, rand, how, ...rest) => {
        const hold = safe(
          "calendar",
          () => {
            // a career lived in together has one calendar for everybody (the "together" plugin)
            const tg = ctx.services.has("together") ? ctx.services.get("together") : null;
            // (friends with the hub's own window do not live in it: they are waited for as always)
            if (tg && tg.role() && [...host.members].every((id) => tg.lives(id) || tg.livesWith(id))) return null;
            if (setting("calendarTogether") === false || !isCareer(s) || host.kind !== "career" || !host.members.size || Date.now() < host.forceUntil) return null;
            const list = LIFE.waiting(
              [...host.members].map((id) => {
                const e = entryById(id);
                const l = lineOf(id);
                return { id, name: e ? peerName(e) : "?", online: !!(l && l.ch.online), ready: host.ready.get(id) || "ready" };
              })
            );
            return list.length ? list : null;
          },
          null
        );
        if (!hold) return next(s, rand, how, ...rest);
        // the host hears whom it waits for (not on every try of a simulation), the friends that the host wants to go on
        if (Date.now() - host.waitSaid > 15000) {
          host.waitSaid = Date.now();
          ctx.ui.push("calendar", { waiting: hold });
        }
        for (const id of host.members) {
          if (Date.now() - (host.waitTold.get(id) || 0) < 60000) continue;
          host.waitTold.set(id, Date.now());
          const u = userOf(s);
          tell(id, "party:wait", { by: (u && u.name) || "" });
        }
        return { stopped: "drill", coop: true, waiting: hold };
      },
      { priority: 1000 }
    );
  } else log.warn("co-op: league:advance not found: the calendar does not wait for the party");

  /** host: "continue anyway" (the calendar does not wait for 20 seconds) */
  ctx.actions.register("advanceAnyway", () => {
    host.forceUntil = Date.now() + 20000;
    return { ok: true };
  });

  /** this hub's picture for the party's header (the window makes it 64 px): kept, and sent to every friend online */
  const faceSent = new Map(); // pairing id -> the picture we sent (its length and end)
  const faceKey = (img) => (img ? `${img.length}:${img.slice(-24)}` : "");
  function sendFace(id) {
    const img = data().face;
    if (!img || faceSent.get(id) === faceKey(img)) return;
    const l = lineOf(id);
    if (!l || !l.ch.online) return;
    faceSent.set(id, faceKey(img));
    tell(id, "you:face", { img });
  }
  ctx.actions.register("setFace", (q) => {
    const img = LIFE.cleanFace(q && q.img);
    if (!img) return { ok: false };
    if (data().face !== img) {
      data().face = img;
      save();
    }
    for (const e of allEntries()) safe("face", () => sendFace(e.id));
    return { ok: true };
  });

  // ---- a friend's player is a person's: the game's AI leaves them be (career-guard.js)
  require("./career-guard").guard({ ctx, log });

  // ---- the host's side: the career's matches together (career-play.js)
  const careerPlay = require("./career-play").makeCareerPlay({
    ctx,
    log,
    safe,
    state,
    isCareer,
    userOf,
    playerOf,
    /** the party's friends: each with their player in this career, online, their game */
    partyFriends: () =>
      [...host.members]
        .map((id) => {
          const e = entryById(id);
          if (!e) return null;
          const l = lineOf(id);
          const caps = (peerOf(e) || {}).caps || [];
          return { id, entry: e, pid: pidHere(e), name: peerName(e), online: !!(l && l.ch.online), game: (host.game.get(id) || {}).state || "off", gameWhy: (host.game.get(id) || {}).why || "", canCareer: caps.includes("career-match"), direct: !!(link && link.linked(id.slice(0, 12))) };
        })
        .filter(Boolean),
    tell,
    startMatch: (m) => startMatch(m),
    cancelMatch: (id) => cancelHosted(id),
    sendYou: (entry, force) => sendYou(entry, force),
    eventName: (s, f) => eventLabel(s, f),
    gameStatus: () => game.pluginStatus(),
    elsewhere: (names) => ctx.ui.push("party", { kind: "elsewhere", names }),
    far: (names) => ctx.ui.push("party", { kind: "far", names }),
    setPhase: (ph) => {
      if (P.PHASES.includes(ph)) host.phase = ph;
      partyToAll();
    },
  });

  /** the host's screens while a match together starts: whom it waits for, and not waiting any longer */
  ctx.actions.register("matchWait", () => careerPlay.waiting(), { duringMatch: true });
  ctx.actions.register("playWithout", () => ({ ok: careerPlay.goOn() }), { duringMatch: true });

  // the hosted match ended in the game: ranked counts it
  ctx.events.on("bm:coop-result", (ev) =>
    safe("coop result", () => {
      // our own ranked match from a host's queue (hosted here): its result goes to that host, who counts it
      const own = friend.qRun;
      if (own && own.names && Number(ev && ev.match) === own.num) {
        const res = M.readResult(ev, own.names);
        clearInterval(own.watch);
        friend.qRun = null;
        if (friend.q && friend.q.host === own.host) friend.q.phase = "playing";
        bmSend({ cmd: "coop", action: "stop", match: own.num });
        log.info(`co-op: our own ranked match ${own.id} ended ${res.score[0]}-${res.score[1]}: to the host to count`);
        // the friends who played it with us: their lines by their player in the host's career
        const lines = {};
        for (const f of own.friends || []) if (res.friends && res.friends[f.id]) lines[f.pid] = res.friends[f.id];
        for (const f of own.friends || []) if (link) safe("match link", () => link.forget(f.link));
        tell(own.host, "q:run", { match: own.id, kind: "result", won: res.won, score: res.score, ot: res.ot, me: res.me ? { ...res.me, team: 0 } : null, friends: lines, bots: res.bots });
        return;
      }
      const run = host.match;
      if (!run || Number(ev && ev.match) !== run.num) return;
      const res = M.readResult(ev, run.names);
      clearInterval(run.watch);
      host.match = null;
      host.phase = "result";
      bmSend({ cmd: "coop", action: "stop", match: run.num });
      partyToAll();
      ctx.events.emit("coop:result", { match: run.id, ...res });
    })
  );

  // the hub restarted while its lobby still waited for friends: nobody starts that match any more, so the game leaves it
  const leftover = setTimeout(
    () =>
      safe("an old lobby", () => {
        const st = game.pluginStatus();
        const c = st && st.alive && st.coop;
        if (!c || c.role !== "host" || c.phase !== "listening" || host.match) return;
        log.info(`co-op: the lobby of before the restart is closed (plugin match ${c.match})`);
        bmSend({ cmd: "coop", action: "stop", match: c.match });
      }),
    8000
  );
  leftover.unref && leftover.unref();
  ctx.events.on("core:stopping", () => clearTimeout(leftover));
  ctx.events.on("core:stopping", () => clearInterval(gameWatch));

  // ------------------------------------------------------------------ the friend in the host's career

  /** their club's list has them too: the squad page, the line-up and the game's own rules go by it, not by the player's
   *  club alone (friends were missing there until 0.3.0) */
  function inSquad(s, p) {
    const t = teamOf(s, p.teamId);
    if (t && Array.isArray(t.playerIds) && !p.retired && !t.playerIds.includes(p.id)) t.playerIds.push(p.id);
    return p;
  }
  /** what somebody new earns: like others of their strength, like the host when both are as strong. makePlayer pays a
   *  star's wage whatever the rating (9000 a week at 60, where the club's stars had 3000) */
  function firstWage(s, host, rating) {
    const others = s.players.filter((p) => p && !p.retired && !p.rlcCoop && Number(p.wage) > 0 && p.id !== host.id && Math.abs(Number(p.rating) - rating) <= 2).map((p) => Number(p.wage)).sort((a, b) => a - b);
    const usual = others.length ? others[Math.floor(others.length / 2)] : 100;
    return Math.max(100, usual, Math.abs(Number(host.rating) - rating) <= 3 ? Number(host.wage) || 0 : 0);
  }
  /** the friend as a player of the host's career, on the host's team (once; again if the career lost them). Without
   *  `any`: only the career the code was made in (at once, as always); with it: the career open now (the first invite) */
  function ensureFriendPlayer(entry, any) {
    const s = state();
    const peer = peerOf(entry);
    if (!isCareer(s) || !peer || !peer.name) return null;
    const cid = careerId(s);
    if (!any && !(isMine(entry) && entry.careerId === cid)) return null;
    const known = pidOf(entry, cid);
    const have = known != null ? playerOf(s, known) : null;
    // somebody we met in a career we live in: their player is there already
    if (entry.met) return have;
    if (have && have.rlcCoop === entry.id) return inSquad(s, have);
    const make = league("makePlayer");
    const host = userOf(s);
    if (!make || !host) return null;
    const usedFn = league("usedNamesSet");
    const used = usedFn ? safe("usedNamesSet", () => usedFn(s), new Set()) : new Set(s.players.map((p) => p && p.name));
    const id = s.players.reduce((max, p) => Math.max(max, Number(p && p.id) || 0), 0) + 1;
    const rating = Math.max(40, Math.min(99, Math.round(Number(peer.rating) || Number(host.rating) || 70)));
    const rand = ctx.career.rand(`coop:${entry.id}`);
    const p = safe("makePlayer", () => make(rand, used, { id, teamId: host.teamId, age: Number(host.age) || 20, rating, name: peer.name, nation: host.nation }), null);
    if (!p || typeof p !== "object") return null;
    p.name = peer.name; // their own name, never one the game made up
    p.teamId = host.teamId;
    p.rlcCoop = entry.id;
    p.wage = Math.min(Number(p.wage) || 0, firstWage(s, host, rating));
    if (host.econ) p.econ = host.econ; // the wage is on the career's scale already: the game would count it down once more
    s.players.push(p);
    inSquad(s, p);
    setPid(entry, cid, p.id);
    save();
    // the host's squad is full: they start at the club of the region with the most room (and choose for themselves)
    const club = teamOf(s, host.teamId);
    if (club && (club.playerIds || []).length > ROSTER) {
      const room = clubChoices(s).slice(1).map((c) => teamOf(s, c.id)).filter((t) => t && t.playerIds.length < ROSTER).sort((a, b) => a.playerIds.length - b.playerIds.length)[0];
      if (room) moveFriend(s, entry, p, room);
    }
    ctx.career.remember({ type: "coop.joined", text: `${p.name} joined ${host.name}'s career (co-op)`, players: [host.id, p.id], teams: [host.teamId] });
    log.info(`co-op: ${p.name} is now a player of the career (id ${p.id}, team ${host.teamId})`);
    ctx.events.emit("coop:friend-player", { id: entry.id, playerId: p.id, name: p.name, state: s });
    try {
      ctx.game.save();
    } catch (e) {
      /* the game saves at its next step */
    }
    const l = lines.get(entry.id);
    if (l) publish(l);
    return p;
  }

  ctx.events.on("game:career-loaded", ({ state: s }) => {
    safe("career loaded", () => {
      const u = userOf(s);
      // the name the friends see: the career's player, unless one was chosen for co-op (setName)
      if (u && !data().nameChosen) {
        data().name = u.name;
        save();
      }
      // a career started with friends picked in its setup: theirs from day one
      if (plan) takePlan(s);
      for (const e of data().hosting) ensureFriendPlayer(e);
      publishAll();
      // the career party comes back: its friends who are online now are invited back
      setTimeout(() => safe("rejoin", () => rejoinAll()), 3000);
    });
  });
  ctx.events.on("game:career-closed", () => safe("career closed", () => publishAll()));

  // ------------------------------------------------------------------ a career together: each friend's own path

  const lastYou = new Map(); // pairing id -> when career:you went out
  /** host: the friend's part of the career (career.js), when the career is open and the friend is online */
  function sendYou(entry, force) {
    const s = state();
    if (!entry || !isCareer(s)) return false;
    const cid = careerId(s);
    const pid = pidOf(entry, cid);
    if (pid == null || !playerOf(s, pid)) return false;
    const l = lineOf(entry.id);
    if (!l || !l.ch.online) return false;
    if (!force && Date.now() - (lastYou.get(entry.id) || 0) < 3000) return false;
    const humans = allEntries()
      .map((e) => pidOf(e, cid))
      .filter((x) => x != null);
    const body = safe("career:you", () => CAREER.youOf(s, pid, { careerName: careerName(s), humans, eventName: (f) => eventLabel(s, f) }), null);
    if (!body) return false;
    lastYou.set(entry.id, Date.now());
    tell(entry.id, "career:you", body);
    return true;
  }
  const sendYouAll = () => {
    const s = state();
    if (isCareer(s)) for (const e of allEntries()) sendYou(e);
  };
  /** an event's name for a fixture, as far as the career knows it */
  function eventLabel(s, f) {
    if (!f) return "";
    const ev = f.eventId != null && Array.isArray(s.events) ? s.events.find((x) => x && x.id === f.eventId) : null;
    return (ev && (ev.name || ev.title)) || f.round || "";
  }
  ctx.events.on("game:day-advanced", () => safe("career:you", () => sendYouAll()));
  ctx.events.on("game:career-loaded", () => setTimeout(() => safe("career:you", () => sendYouAll()), 1500));

  /** host: invite a friend into the party from the Co-op tab (for the career's matches). Any pairing: who made the
   *  code does not matter; the friend gets a player in this career now if they have none yet */
  ctx.actions.register("partyInvite", (q) => careerInvite(entryById(q && q.id)));
  function careerInvite(e) {
    const s = state();
    if (!isCareer(s)) return { ok: false, error: "career" };
    if (!e || !peerName(e)) return { ok: false, error: "stranger" };
    const l = lineOf(e.id);
    if (!l || !l.ch.online) return { ok: false, error: "offline" };
    if (host.members.has(e.id)) return { ok: false, error: "inParty" };
    if (host.members.size >= CAREER_PARTY) return { ok: false, error: "partyFull" };
    if (friend.party === e.id) return { ok: false, error: "theirParty" };
    if (!safe("friend player", () => ensureFriendPlayer(e, true), null)) return { ok: false, error: "stranger" };
    const u = userOf(s);
    host.invited.set(e.id, { mode: 3, kind: "career", at: Date.now() });
    tell(e.id, "party:invite", { mode: 3, kind: "career", host: (u && u.name) || "", career: careerName(s) });
    pushView();
    return { ok: true };
  }
  /** the club of a friend's player in this career: { id, name, mine } or null */
  function clubOfFriend(s, e) {
    const pid = pidOf(e, careerId(s));
    const p = pid != null ? playerOf(s, pid) : null;
    const t = p ? teamOf(s, p.teamId) : null;
    return t ? { id: t.id, name: String(t.name || ""), mine: t.id === s.userTeamId } : null;
  }
  /** the clubs of the host's league (its region), the host's own first */
  function clubChoices(s) {
    const mine = teamOf(s, s.userTeamId);
    if (!mine) return [];
    const list = s.teams.filter((t) => t && !t.national && t.id !== mine.id && (mine.region == null || t.region === mine.region) && Array.isArray(t.playerIds));
    list.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return [{ id: mine.id, name: String(mine.name || ""), mine: true }, ...list.slice(0, 60).map((t) => ({ id: t.id, name: String(t.name || ""), mine: false }))];
  }
  /** a friend's player to that club, on the same contract; true when they are there */
  function moveFriend(s, e, p, to) {
    const move = league("completeTransfer");
    if (typeof move !== "function") return false;
    const from = teamOf(s, p.teamId);
    const seasons = Math.max(1, Number(p.contractSeasons) || 1);
    safe("friend's club", () => move(s, p, from, to, 0, seasons, Number(p.wage) || 0, ctx.career.rand(`coop-club:${e.id}:${to.id}`)));
    if (p.teamId !== to.id) return false;
    ctx.career.remember({ type: "coop.club", text: `${p.name} moved to ${to.name} (co-op)`, players: [p.id], teams: [to.id] });
    log.info(`co-op: ${p.name} plays for ${to.name} now`);
    return true;
  }
  /**
   * The host changed clubs (a transfer, a new job): the friends who played beside them come along, else the first
   * match after the move would be without them (champ: "my friend and I are trying to sign with a different team").
   * Seen once a day and when the career opens, whatever moved the host. A full squad lets its weakest other player go,
   * as it does for a manager who brings their own player (club-offers). Setting "moveTogether" (on).
   */
  function moveTogether(s) {
    if (!isCareer(s) || s.userTeamId == null || s.freeAgency || midMatch(s)) return; // a match is on: the next day
    const box = store.get(s);
    const before = box.club;
    // out of contract into a team without an org (Road to Pro): the friends keep their club, and come along to the next one
    if (before != null && before !== s.userTeamId && (teamOf(s, s.userTeamId) || {}).rlcFreeAgent) return;
    box.club = s.userTeamId;
    if (before == null || before === s.userTeamId || setting("moveTogether") === false) return;
    const to = teamOf(s, s.userTeamId);
    if (!to || to.national) return;
    if (bring(s, before, to).length) pushView();
  }
  /** a career match (or a series between two games) is on: nobody changes clubs, its line-ups are made */
  const midMatch = (s) => !!host.match || !!(s && s.pendingMatch != null);
  /**
   * The friends at the club `before` (or only the player `only`) to the club `to`; a full squad lets its weakest other
   * player go, never the host or a friend. Returns who moved: { pid, out: the name of the player who left, or "" }.
   */
  function bring(s, before, to, only) {
    const cid = careerId(s);
    const byPid = new Map(allEntries().filter((e) => pidOf(e, cid) != null).map((e) => [Number(pidOf(e, cid)), e]));
    const max = Number(safe("roster size", () => ctx.game.get("league", "ROSTER_MAX"), 0)) || 0;
    const release = league("completeTransfer");
    const moved = [];
    for (const x of LIFE.comeAlong(s, before, to, [...byPid.keys()], max, only != null ? [Number(only)] : undefined)) {
      const out = x.out != null ? playerOf(s, x.out) : null;
      if (out && typeof release === "function") safe("make room", () => release(s, out, to, null, 0, null, null, null));
      const e = byPid.get(x.pid);
      if (!moveFriend(s, e, playerOf(s, x.pid), to)) continue;
      moved.push({ pid: x.pid, out: out && out.teamId !== to.id ? String(out.name || "") : "" });
      sendYou(e, true);
    }
    return moved;
  }
  ctx.events.on("game:day-advanced", ({ state: s }) => safe("move together", () => moveTogether(s)));
  ctx.events.on("game:career-loaded", ({ state: s }) => safe("move together", () => moveTogether(s)));
  ctx.events.on("club-offers:moved", ({ state: s }) => safe("move together", () => moveTogether(s))); // a manager's new job

  /**
   * host: a friend's player to another club of the career, or back to the host's. Then they play for that club: with
   * the host when it is the host's, against the host when the two clubs meet (career-play.js). A free move on the
   * same contract, at any time but during a match or a series (the friends decide where they play, not the transfer
   * window). A full squad lets its weakest other player go (`out` in the answer).
   */
  ctx.actions.register("friendClub", (q) => {
    const s = state();
    if (!isCareer(s)) return { ok: false, error: "career" };
    const e = entryById(q && q.id);
    const pid = e ? pidOf(e, careerId(s)) : null;
    const p = pid != null ? playerOf(s, pid) : null;
    const to = teamOf(s, q && q.teamId);
    if (!p || !to || to.national) return { ok: false, error: "stranger" };
    if ((teamOf(s, s.userTeamId) || {}).rlcFreeAgent) return { ok: false, error: "road" };
    if (p.teamId === to.id) return { ok: true };
    if (midMatch(s)) return { ok: false, error: "busy" };
    const [done] = bring(s, p.teamId, to, p.id);
    if (!done) return { ok: false, error: "game" };
    try {
      ctx.game.save();
    } catch (err) {
      /* saved with the game's next save */
    }
    pushView();
    return { ok: true, club: to.name, out: done.out };
  });

  /** host: send a friend out of the party */
  ctx.actions.register("partyRemove", (q) => {
    const e = entryById(q && q.id);
    if (e) remember(e.id, false);
    if (!e || !host.members.delete(e.id)) return { ok: false };
    host.game.delete(e.id);
    ctx.events.emit("coop:party", { kind: "leave", id: e.id, playerId: pidHere(e) });
    partyTo(e.id, { kicked: true });
    partyToAll();
    pushView();
    return { ok: true };
  });

  // ------------------------------------------------------------------ actions for the window

  function view() {
    const s = state();
    const cid = isCareer(s) ? careerId(s) : null;
    const d = data();
    const lineOf = (id) => lines.get(id);
    // an invite is for now: after 15 minutes it is gone
    for (const [id, x] of friend.invites) if (Date.now() - x.at > INVITE_MS) friend.invites.delete(id);
    for (const [id, x] of host.invited) if (Date.now() - x.at > INVITE_MS) host.invited.delete(id);
    const invites = [...friend.invites.entries()].map(([id, x]) => ({ id, mode: x.mode, kind: x.kind || "ranked", host: x.host, career: x.career }));
    const fp = friend.party
      ? {
          id: friend.party,
          host: peerName(entryById(friend.party)),
          mode: (friend.state && friend.state.mode) || 2,
          kind: (friend.state && friend.state.kind) || "ranked",
          phase: (friend.state && friend.state.phase) || "idle",
          mates: (friend.state && friend.state.mates) || [],
          game: friend.game,
          match: friend.match ? { id: friend.match.id, stage: friend.match.stage, why: friend.match.why } : null,
        }
      : null;
    return {
      invites,
      party: fp,
      result: friend.result,
      // our own side in someone's career party: what the calendar sees of us, our last training
      me: { ready: friend.readySent || "ready", away: !!friend.away, train: friend.train, face: data().face || null },
      relays: pool ? pool.connected : 0,
      myName: d.name || "",
      // host: the party as it is now (for the party list beside the friends)
      hostParty: cid ? { kind: host.kind, phase: host.phase, size: host.members.size, max: host.members.size && host.kind !== "career" ? 2 : CAREER_PARTY, together: setting("careerTogether") !== false, careerMatch: careerPlay.running() } : null,
      inCareer: !!cid,
      careerName: cid ? careerName(s) : "",
      // the clubs a friend's player can be moved to (the host's league: its region's clubs)
      // (on the Road to Pro the friend is in the user's own team: road-to-pro/duo.js)
      clubs: cid && !(teamOf(s, s.userTeamId) || {}).rlcFreeAgent ? clubChoices(s) : [],
      max: MAX_FRIENDS,
      /** the career's code, once it was made */
      door: cid ? (d.doors.find((x) => x.careerId === cid) || {}).code || null : null,
      // everyone we are paired with, whoever made the code: each can be invited and can invite us
      mates: allEntries().map((e) => {
        const l = lineOf(e.id);
        const peer = peerOf(e) || {};
        const pending = isMine(e) && !(e.friend && e.friend.pub);
        return {
          id: e.id,
          mine: isMine(e),
          code: pending ? e.code : null,
          codeCareer: isMine(e) ? e.careerName || "" : "",
          name: peer.name || "",
          career: peer.career || "",
          careerOpen: !!peer.careerOpen,
          you: peer.you || null,
          path: peer.path || null,
          // Road to Pro together: the road as the host shows it, the team's chat, the last series
          road: peer.roadOn === false ? null : peer.road || null,
          roadChat: peer.road && peer.roadOn !== false ? (peer.roadChat || []).slice(-40) : null,
          roadRecap: peer.roadRecap || null,
          roadAsked: peer.roadAsked && Date.now() - peer.roadAsked.at < 5 * 60 * 1000 ? peer.roadAsked : null,
          playerId: cid ? pidOf(e, cid) : null,
          face: peer.face || null,
          ready: host.members.has(e.id) ? host.ready.get(e.id) || "ready" : null,
          // the club the friend's player is at in this career (theirs to change: friendClub)
          club: cid ? clubOfFriend(s, e) : null,
          online: !!(l && l.ch.online),
          linked: !!(link && link.linked(e.id.slice(0, 12))),
          inParty: host.members.has(e.id),
          invited: host.invited.has(e.id),
          theirParty: friend.party === e.id,
          game: (host.game.get(e.id) || {}).state || "off",
          // their stream, when they are live (you can write in its chat)
          live: liveOf(e.id),
        };
      }),
      hosting: d.hosting
        .filter((e) => e.careerId === cid)
        .map((e) => {
          const l = lineOf(e.id);
          return {
            id: e.id,
            code: e.friend && e.friend.pub ? null : e.code,
            created: e.created,
            friend: e.friend ? { name: e.friend.name || "", playerId: e.friend.playerId ?? null } : null,
            online: !!(l && l.ch.online),
            linked: !!(link && link.linked(e.id.slice(0, 12))),
            inParty: host.members.has(e.id),
            invited: host.invited.has(e.id),
            game: (host.game.get(e.id) || {}).state || "off",
          };
        }),
      joined: d.joined.map((e) => {
        const l = lineOf(e.id);
        return {
          id: e.id,
          host: e.host ? { name: e.host.name || "", career: e.host.career || "", careerOpen: !!e.host.careerOpen, you: e.host.you || null } : null,
          path: (e.host && e.host.path) || null,
          online: !!(l && l.ch.online),
          linked: !!(link && link.linked(e.id.slice(0, 12))),
        };
      }),
    };
  }

  ctx.actions.register("view", () => view(), { duringMatch: true });
  /** your name in your friends' careers (a friend without a career of their own has none) */
  const setName = (q) => {
    const name = String((q && q.name) || "")
      .replace(/[\u0000-\u001f"\\]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 24);
    if (name.length < 2) return { ok: false, error: "name" };
    const d = data();
    d.name = name;
    d.nameChosen = true;
    save();
    publishAll();
    for (const x of doors.values()) x.leave({ name: nameNow() });
    pushView();
    return { ok: true, name };
  };
  ctx.actions.register("setName", setName);

  /** the career's code: the same one for everybody, as often as it is asked for */
  /** what the career together (its pages) asks of us, the same as our own window: careerCode, careerCodeNew, redeem, setName */
  /** @type {Record<string, Function>} */ const calls = {};
  const action = (/** @type {string} */ id, /** @type {Function} */ fn) => {
    calls[id] = fn;
    ctx.actions.register(id, fn);
  };
  action("careerCode", () => {
    const s = state();
    if (!isCareer(s)) return { ok: false, error: "career" };
    const x = doorOf(careerId(s), careerName(s));
    safe("the career's id", () => ctx.game.save());
    return { ok: true, code: x.code, id: x.id };
  });
  /** a new one: the old code opens nothing any more (who is in stays in) */
  action("careerCodeNew", () => {
    const s = state();
    if (!isCareer(s)) return { ok: false, error: "career" };
    const cid = careerId(s);
    const d = data();
    for (const x of d.doors.filter((y) => y.careerId === cid)) {
      const o = doors.get(x.id);
      if (o) o.stop(), doors.delete(x.id);
    }
    d.doors = d.doors.filter((y) => y.careerId !== cid);
    const x = doorOf(cid, careerName(s));
    return { ok: true, code: x.code, id: x.id };
  });

  ctx.actions.register("invite", () => {
    const s = state();
    if (!isCareer(s)) return { ok: false, error: "career" };
    const cid = careerId(s);
    const d = data();
    if (d.hosting.filter((e) => e.careerId === cid).length >= MAX_FRIENDS) return { ok: false, error: "full" };
    const { code, secret } = CODE.create();
    const entry = { id: CODE.derive(secret).id, secret: secret.toString("hex"), code, created: new Date().toISOString(), careerId: cid, careerName: careerName(s), friend: null };
    d.hosting.push(entry);
    ctx.data.saveNow();
    try {
      ctx.game.save(); // the career's id is in the save now
    } catch (e) {
      /* later */
    }
    startNet().then(() => open(entry, "host"));
    log.info(`co-op: new invite ${entry.id} for ${entry.careerName}`);
    return { ok: true, code, id: entry.id };
  });

  // ------------------------------------------------------------------ a new career together, from its first day
  //
  // In the new-career setup's start step (ui.js) the user picks the friends they are paired with, or makes a code
  // there (it belongs to the career about to start). When that career loads, each of them is a player of the user's
  // club at once, and those who are online are invited into the career party: the career is shared from day one.
  const PLAN_MS = 10 * 60 * 1000;
  let plan = null; // { ids: string[], at }
  /** the start step's list: everyone we are paired with (named), online or not; a code made there and not used yet */
  ctx.actions.register("setupFriends", () => {
    const d = data();
    const list = allEntries()
      .filter((e) => peerName(e))
      .map((e) => {
        const l = lineOf(e.id);
        return { id: e.id, name: peerName(e), online: !!(l && l.ch.online) };
      });
    const fresh = d.hosting.find((e) => e.careerId == null && !(e.friend && e.friend.pub));
    const door = d.doors.find((x) => x.careerId == null);
    return { ok: true, list, code: fresh ? fresh.code : door ? door.code : null, max: MAX_FRIENDS };
  });
  /** a code in the start step: for the career about to start (it takes the career when it loads) */
  ctx.actions.register("setupCode", () => {
    const d = data();
    const fresh = d.hosting.find((e) => e.careerId == null && !(e.friend && e.friend.pub));
    if (fresh) return { ok: true, code: fresh.code, id: fresh.id };
    const x = doorOf(null, "");
    return { ok: true, code: x.code, id: x.id };
  });
  /** the start button: these friends play the new career with us from its first day */
  ctx.actions.register("planCareer", (q) => {
    const ids = Array.isArray(q && q.ids) ? q.ids.filter((x) => typeof x === "string" && entryById(x)).slice(0, MAX_FRIENDS) : [];
    const pending = [...data().hosting, ...data().doors].some((e) => e.careerId == null);
    plan = ids.length || pending ? { ids, at: Date.now() } : null;
    return { ok: true };
  });
  /** the career of the plan loaded: codes made for it take it, the picked friends are its players, the online ones are
   *  invited into its party (the party has room for two) */
  function takePlan(s) {
    const p = plan;
    plan = null;
    if (!p || Date.now() - p.at > PLAN_MS || !isCareer(s)) return;
    const cid = careerId(s);
    const d = data();
    for (const e of [...d.doors, ...d.hosting]) {
      if (e.careerId != null) continue;
      e.careerId = cid;
      e.careerName = careerName(s);
      log.info(`co-op: the code ${e.id} belongs to ${e.careerName} now`);
    }
    ctx.data.saveNow();
    const made = [];
    for (const id of p.ids) {
      const e = entryById(id);
      if (e && safe("friend player", () => ensureFriendPlayer(e, true), null)) made.push(e);
    }
    if (!made.length) return;
    log.info(`co-op: a new career with ${made.map((e) => peerName(e)).join(", ")} from its first day`);
    const u = userOf(s);
    let room = Math.max(0, CAREER_PARTY - host.members.size);
    for (const e of made) {
      const l = lineOf(e.id);
      if (!room || !l || !l.ch.online || host.members.has(e.id) || friend.party === e.id) continue;
      room--;
      host.invited.set(e.id, { mode: 3, kind: "career", at: Date.now() });
      tell(e.id, "party:invite", { mode: 3, kind: "career", host: (u && u.name) || "", career: careerName(s) });
    }
    pushView();
  }

  action("redeem", (q) => {
    const r = CODE.decode(q && q.code);
    if (r.error) return { ok: false, error: r.error };
    const id = CODE.derive(r.secret).id;
    const d = data();
    if (r.door) {
      if (d.doors.some((x) => x.id === id)) return { ok: false, error: "own" };
      if (d.joined.some((e) => e.door === id) || d.knocks.some((x) => x.id === id)) return { ok: true, id, already: true };
      const x = { id, secret: r.secret.toString("hex"), created: new Date().toISOString() };
      d.knocks.push(x);
      ctx.data.saveNow();
      startNet().then(() => knock(x));
      log.info(`co-op: knocking at ${id}`);
      return { ok: true, id };
    }
    if (d.hosting.some((e) => e.id === id)) return { ok: false, error: "own" };
    if (d.joined.some((e) => e.id === id)) return { ok: true, id, already: true };
    const entry = { id, secret: r.secret.toString("hex"), created: new Date().toISOString(), host: null };
    d.joined.push(entry);
    ctx.data.saveNow();
    startNet().then(() => open(entry, "friend"));
    log.info(`co-op: joined pairing ${id}`);
    return { ok: true, id };
  });

  /** the host ends a pairing (the friend's player stays in the career, as an ordinary player) */
  ctx.actions.register("revoke", (q) => {
    const d = data();
    const i = d.hosting.findIndex((e) => e.id === (q && q.id));
    if (i < 0) return { ok: false };
    const [e] = d.hosting.splice(i, 1);
    shut(e, true);
    // out of the ranked party too
    host.invited.delete(e.id);
    host.game.delete(e.id);
    if (host.members.delete(e.id)) ctx.events.emit("coop:party", { kind: "leave", id: e.id, playerId: pidHere(e) });
    const l = lines.get(e.id);
    if (l) {
      l.ch.send("revoked", null).finally(() => l.ch.stop(true));
      lines.delete(e.id);
    }
    if (link) link.forget(e.id.slice(0, 12));
    const s = state();
    const known = isCareer(s) ? pidOf(e, careerId(s)) : null;
    const p = known != null ? playerOf(s, known) : null;
    if (p) delete p.rlcCoop;
    if (friend.party === e.id) {
      friend.party = null;
      friend.state = null;
      friend.match = null;
    }
    friend.invites.delete(e.id);
    ctx.data.saveNow();
    return { ok: true };
  });

  /** the friend leaves a pairing */
  ctx.actions.register("leave", (q) => {
    const d = data();
    const i = d.joined.findIndex((e) => e.id === (q && q.id));
    if (i < 0) return { ok: false };
    const [e] = d.joined.splice(i, 1);
    shut(e, false);
    friend.invites.delete(e.id);
    if (friend.party === e.id) leaveFriendParty();
    host.invited.delete(e.id);
    host.game.delete(e.id);
    if (host.members.delete(e.id)) {
      partyTo(e.id, { kicked: true });
      ctx.events.emit("coop:party", { kind: "leave", id: e.id, playerId: pidHere(e) });
    }
    const s = state();
    const known = isCareer(s) ? pidOf(e, careerId(s)) : null;
    const pl = known != null ? playerOf(s, known) : null;
    if (pl) delete pl.rlcCoop;
    const l = lines.get(e.id);
    if (l) {
      // the other side forgets it too (both ways now: they may have invited us, or have us in their party)
      l.ch.send("revoked", null).finally(() => l.ch.stop(true));
      lines.delete(e.id);
    }
    if (link) link.forget(e.id.slice(0, 12));
    ctx.data.saveNow();
    return { ok: true };
  });

  // the other side ended the pairing (either side can): it goes here too, out of any party
  ctx.events.on("coop:message", ({ id, type }) => {
    if (type !== "revoked") return;
    const d = data();
    const e = entryById(id);
    if (!e) return;
    const list = isMine(e) ? d.hosting : d.joined;
    list.splice(list.indexOf(e), 1);
    shut(e, false);
    friend.invites.delete(id);
    if (friend.party === id) {
      friend.party = null;
      friend.state = null;
      friend.match = null;
    }
    host.invited.delete(id);
    host.game.delete(id);
    if (host.members.delete(id)) ctx.events.emit("coop:party", { kind: "leave", id, playerId: pidHere(e) });
    const s = state();
    const known = isCareer(s) ? pidOf(e, careerId(s)) : null;
    const pl = known != null ? playerOf(s, known) : null;
    if (pl) delete pl.rlcCoop;
    const l = lines.get(id);
    if (l) l.ch.stop(false);
    lines.delete(id);
    if (link) link.forget(id.slice(0, 12));
    ctx.data.saveNow();
    pushView();
  });

  // what the window draws at once (the Social panel's co-op row)
  ctx.ui.snapshot(() => {
    const v = safe("snapshot", () => view(), null);
    if (!v) return null;
    return { relays: v.relays, hosting: v.hosting.map((h) => ({ id: h.id, name: h.friend && h.friend.name, online: h.online })), joined: v.joined.map((j) => ({ id: j.id, name: j.host && j.host.name, online: j.online })) };
  });

  // other plugins (ranked): who is linked, and a line to send on
  /** a hosted friend for ranked: { id, playerId, name, online, inParty, invited, game, why } */
  function friendOf(e) {
    const l = lineOf(e.id);
    const g = host.game.get(e.id) || { state: "off", why: "" };
    return { id: e.id, playerId: pidHere(e), name: peerName(e), online: !!(l && l.ch.online), inParty: host.members.has(e.id), invited: host.invited.has(e.id), game: g.state, why: g.why, ready: host.ready.get(e.id) || "ready", face: (peerOf(e) || {}).face || null };
  }
  ctx.services.provide("coop", {
    version: 2,
    /**
     * the friends for the career open now: everyone we are paired with (whoever made the code) who has a player in it.
     * make: give an online friend without one their player now (ranked's invite list: the user is about to invite)
     */
    friends: (o) => {
      const s = state();
      if (!isCareer(s)) return [];
      const cid = careerId(s);
      const out = [];
      for (const e of allEntries()) {
        if (o && o.make && pidOf(e, cid) == null) {
          const l = lineOf(e.id);
          if (l && l.ch.online && peerName(e)) safe("friend player", () => ensureFriendPlayer(e, true));
        }
        if (pidOf(e, cid) != null) out.push(friendOf(e));
      }
      return out;
    },
    /** the friend behind a player of this career, or null */
    friendOfPlayer: (pid) => {
      const e = entryOfPlayer(pid);
      return e ? friendOf(e) : null;
    },
    /** Road to Pro: a message of the road to the friend behind a player (road.js); false when they are not there */
    roadTell: (pid, type, body) => {
      const e = entryOfPlayer(pid);
      const l = e && lineOf(e.id);
      if (!l || !l.ch.online || !/^road:(view|recap|chat|answer)$/.test(type)) return false;
      tell(e.id, type, body);
      return true;
    },
    /** Road to Pro: a short note in our own Rocket League (menu and free play only) */
    toast: (title, text) => gameToast(title, text),
    /** host: invite the friend behind a player into the career party */
    careerInvite: (pid) => careerInvite(entryOfPlayer(pid)),
    /** host: invite the friend behind a player into the ranked party */
    invite: (pid, mode, careerLabel) => {
      const e = entryOfPlayer(pid);
      if (!e) return { ok: false, error: "stranger" };
      const l = lineOf(e.id);
      if (!l || !l.ch.online) return { ok: false, error: "offline" };
      // in the (career) party already: ranked's party of the day takes them at once (the party is one)
      if (host.members.has(e.id)) {
        ctx.events.emit("coop:party", { kind: "join", id: e.id, playerId: pid, mode: Number(mode) === 3 ? 3 : 2, for: "ranked" });
        return { ok: true, name: peerName(e), already: true };
      }
      if (friend.party === e.id) return { ok: false, error: "theirParty" };
      const s = state();
      const u = isCareer(s) ? userOf(s) : null;
      host.invited.set(e.id, { mode: Number(mode) === 3 ? 3 : 2, at: Date.now() });
      tell(e.id, "party:invite", { mode: Number(mode) === 3 ? 3 : 2, host: (u && u.name) || "", career: careerLabel || careerName(s) });
      return { ok: true, name: peerName(e) };
    },
    /** host: the friend leaves the party (ranked ended it, or the host sent them off) */
    remove: (pid, why) => {
      const e = entryOfPlayer(pid);
      // ranked's own party ends every day ("closed"); a career party is not ranked's to close: it stays (only the
      // friend's place in ranked's party ends, ranked's side)
      if (e && why === "closed" && host.kind === "career" && host.members.has(e.id)) return false;
      if (!e || !host.members.delete(e.id)) return false;
      host.game.delete(e.id);
      partyTo(e.id, why === "closed" ? { closed: true } : { kicked: true });
      partyToAll();
      return true;
    },
    /**
     * host: the party's phase for the friends' screens (idle, searching, found, result), with the match as ranked
     * shows it (view: the teams, the stakes, the search's clock): the friends see the same screen as guests. A view
     * stays until the match is over.
     */
    phase: (ph, mode, view) => {
      if (P.PHASES.includes(ph)) host.phase = ph;
      if (mode) host.mode = Number(mode) === 3 ? 3 : 2;
      if (view && typeof view === "object") {
        host.view = view;
        host.viewAt = Date.now();
      } else if (ph === "idle" || ph === "result") host.view = null;
      partyToAll();
    },
    /** host: start a match with the friends of the party; resolves { ok, why } once it is on (or given up) */
    startMatch: (m) => startMatch(m),
    /** host: give up the start (or the running match: nothing is counted) */
    cancelMatch: (id) => cancelHosted(id),
    running: () => (host.match ? { id: host.match.id, stage: host.match.stage } : null),
    /** host: the career game played together now ({ id, fixture }) or null */
    careerMatch: () => careerPlay.running(),
    /** ranked: a player's rank in a mode for the party's screens ((pid, mode) -> { mmr, tier, div }) */
    useMateInfo: (fn) => {
      mateInfo = typeof fn === "function" ? fn : null;
      partyToAll();
    },
    /** ranked: our own ranks for the friends (() -> what party.js cleanRanks reads, or null) */
    useMyRanks: (fn) => {
      myRanks = typeof fn === "function" ? fn : null;
      ranksChanged();
    },
    ranksChanged: () => ranksChanged(),
    /**
     * ranked's leaderboards: the paired friends who have no player in the career open now, with the ranks of their own
     * career as they last told them: { id, name, online, region, org, modes }. One person once, however often paired.
     */
    friendRanks: () => {
      const s = state();
      if (!isCareer(s)) return [];
      const cid = careerId(s);
      const who = (e) => (peerOf(e) || {}).pub || e.id;
      const here = new Set(allEntries().filter((e) => pidOf(e, cid) != null && playerOf(s, pidOf(e, cid))).map(who));
      const out = new Map();
      for (const e of allEntries()) {
        const p = peerOf(e);
        if (!p || !p.name || !p.ranks || here.has(who(e))) continue;
        const l = lineOf(e.id);
        const online = !!(l && l.ch.online);
        // paired twice: the pairing that is online has the newer ranks
        if (out.has(who(e)) && !online) continue;
        out.set(who(e), { id: e.id, name: p.name, online, ...p.ranks });
      }
      return [...out.values()];
    },
    /**
     * this hub is a friend in someone's party: { host, mode, kind, phase, mates, game, match } or null. In a party only
     * the host searches; the friend's own ranked must not queue on its own (it would play alone, with a bot).
     */
    friendParty: () => {
      if (!friend.party) return null;
      const st = friend.state || {};
      // our own search in the host's queue found a match: its screen (a ranked guest screen, as in a party search)
      const q = friend.q && friend.q.host === friend.party ? friend.q : null;
      // (in a match as soon as the host's queue put us in one: its screen shows it while it still searches)
      const qMatch = !!(q && q.view);
      return {
        id: friend.party,
        host: peerName(entryById(friend.party)),
        mode: qMatch ? q.mode : st.mode || 2,
        kind: qMatch ? "ranked" : st.kind || "ranked",
        phase: qMatch ? q.phase : st.phase || "idle",
        mates: st.mates || [],
        game: friend.game,
        match: friend.match ? { stage: friend.match.stage } : null,
        view: qMatch ? q.view : st.view || null,
        queue: q ? { mode: q.mode, since: q.since, phase: q.phase } : null,
      };
    },
    /** the friend: open (or try again to open) Rocket League for the host's party, the hub's own way */
    prepareGame: () => {
      if (!friend.party) return false;
      if (friend.game.state !== "ready") {
        friend.game = { state: "off", why: "" };
        prepareFriendGame().catch(() => {});
      }
      return true;
    },
    /** the friend: search ranked on our own in the host's career (its shared queue); mode 1 to 3 */
    queueEnter: (mode) => {
      if (!friend.party || friend.match) return false;
      const m = Math.round(Number(mode));
      const md = m >= 1 && m <= 3 ? m : 2;
      friend.q = { host: friend.party, mode: md, since: Date.now(), phase: "searching", view: null };
      if (friend.game.state !== "ready" && !friend.preparing) prepareFriendGame().catch(() => {});
      tell(friend.party, "q:enter", { mode: md, game: friend.game.state });
      pushView();
      return true;
    },
    /** the friend: stop our search (only while it searches; a found match is played) */
    queueLeave: () => {
      if (!friend.q) return false;
      if (friend.q.phase !== "searching") return false;
      tell(friend.q.host, "q:leave", {});
      friend.q = null;
      pushView();
      return true;
    },
    /** the friend: our end screen offers the next search of our own (ranked leaves the hold to us then) */
    queueOffer: () => (!!qflow.offer && Date.now() - qflow.offer < 2 * 60 * 1000) || Date.now() - qflow.taken < 5000,
    /** the friend: our search, or null ({ host, mode, since, phase }) */
    queueOf: () => (friend.q ? { host: peerName(entryById(friend.q.host)), mode: friend.q.mode, since: friend.q.since, phase: friend.q.phase } : null),
    /** host: a friend's own match from our queue, to be played on their PC ({ match, mode, seconds, diff, bots, view }) */
    queueMatch: (pid, spec) => {
      const e = entryOfPlayer(pid);
      if (!e || !spec) return false;
      const packed = spec.view ? P.packView({ ...spec.view, age: 0, you: Number(pid) }) : null;
      // a friends' match: the addresses each side needs for the match's own link (as the friends told us)
      let duel = spec.duel || null;
      const addrsOf = (p) => {
        const x = entryOfPlayer(p);
        return (x && peerAddrs.get(x.id)) || [];
      };
      if (duel && duel.role === "host") duel = { ...duel, peers: duel.peers.map((x) => ({ ...x, addrs: addrsOf(x.pid) })) };
      else if (duel && duel.role === "join") duel = { ...duel, addrs: addrsOf(duel.server) };
      tell(e.id, "q:match", { ...spec, view: packed, duel });
      return true;
    },
    /** host: a joiner of a friends' match: join the server's lobby now ({ match, stop }) */
    queueGo: (pid, body) => {
      const e = entryOfPlayer(pid);
      if (!e) return false;
      tell(e.id, "q:go", body || {});
      return true;
    },
    /** host: the server of a friends' match: a joiner is in, or not ({ match, pid, name, joined, why }) */
    queuePeer: (pid, body) => {
      const e = entryOfPlayer(pid);
      if (!e) return false;
      tell(e.id, "q:peer", body || {});
      return true;
    },
    /** host: a friend's search in our queue, as their screen shows it (phase, the match's view from our side, why) */
    queueState: (pid, phase, mode, view, why) => {
      const e = entryOfPlayer(pid);
      if (!e) return false;
      const packed = view ? P.packView({ ...view, age: 0, you: Number(pid) }) : null;
      tell(e.id, "q:state", { phase, mode, view: packed, why: why || "" });
      return true;
    },
    /** the friend leaves the party they are in */
    leaveParty: () => {
      if (!friend.party) return false;
      leaveFriendParty();
      pushView();
      return true;
    },
    /** host: the counted result to one friend (their MMR in it) */
    sendResult: (pid, body) => {
      const e = entryOfPlayer(pid);
      if (e) tell(e.id, "match:result", body);
    },
    view: () => view(),
    /**
     * everybody at the other end of a pairing, for a career together: { id, mine, name, online, linked, together, pid, careerId, career, home, face }
     * mine: we made the code (they live in our career), else theirs; pid: their player in the career open now
     */
    peers: () => {
      const s = state();
      const cid = isCareer(s) ? careerId(s) : null;
      return allEntries().map((e) => {
        const l = lineOf(e.id);
        const p = peerOf(e) || {};
        return { id: e.id, mine: isMine(e), met: !!e.met, who: p.pub || "", name: p.name || "", online: !!(l && l.ch.online), linked: !!(link && link.linked(e.id.slice(0, 12))), together: (p.caps || []).includes("together"), pid: cid ? pidOf(e, cid) : null, here: isMine(e) && e.careerId === cid, career: p.career || "", open: !!p.careerOpen, you: !!p.you, life: p.life !== false, road: p.roadOn === true, home: p.home || null, face: p.face || null };
      });
    },
    /**
     * host: these friends play the next career match with us. They live in this career, so they are in its party
     * without being asked; who was in it this way and is not needed any more goes out of it
     */
    seat: (want) => {
      const s = state();
      if (!isCareer(s) || host.match || friend.match || (friend.party && friend.party !== friend.seat) || (host.members.size && host.kind !== "career")) return false;
      const u = userOf(s);
      for (const m of [...host.members]) {
        if (!host.seated.has(m) || want.includes(m)) continue;
        host.seated.delete(m);
        host.members.delete(m);
        host.game.delete(m);
        host.ready.delete(m);
        partyTo(m, { closed: true });
        ctx.events.emit("coop:party", { kind: "leave", id: m, playerId: pidHere(entryById(m)) });
      }
      for (const id of want) {
        const inv = host.invited.get(id);
        const l = lineOf(id);
        if (host.members.has(id) || !entryById(id) || !l || !l.ch.online || host.members.size >= CAREER_PARTY || (inv && Date.now() - inv.at < 20000)) continue;
        host.seated.add(id);
        host.invited.set(id, { mode: 3, kind: "career", at: Date.now(), living: true });
        tell(id, "party:invite", { mode: 3, kind: "career", host: (u && u.name) || "", career: careerName(s), living: true });
      }
      return true;
    },
    /**
     * host: a friend has just come (back) into our career. A hub that started again has forgotten the party: asked now,
     * it says so and gets its seat back in a moment. Before, that came out when the next match started, and stopped it
     */
    reseat: (id) => {
      if (!host.members.has(id) || host.match) return false;
      partyTo(id);
      return true;
    },
    /** a secret for two friends of ours who play in one career and do not know each other yet */
    introduction: () => CODE.create().secret.toString("hex"),
    /**
     * The other end of an introduction: a pairing with somebody who lives in the same career, as if one had given the
     * other a code. first: we are the one who "made" it; pid: their player in the career that is open
     */
    meet: ({ secret, first, name, pid, from }) => {
      const s = state();
      if (!isCareer(s) || !/^[0-9a-f]{32}$/.test(String(secret)) || !playerOf(s, pid)) return false;
      const id = CODE.derive(Buffer.from(secret, "hex")).id;
      const cid = careerId(s);
      const d = data();
      const had = allEntries().find((e) => e.id === id || (e.met && e.players && e.players[cid] === Number(pid)));
      if (had && had.id === id) return true;
      // a pairing with them from an earlier introduction: the new one takes its place
      if (had && had.met) {
        if (friend.party === had.id || host.members.has(had.id)) return false;
        const list = isMine(had) ? d.hosting : d.joined;
        list.splice(list.indexOf(had), 1);
        shut(had, false);
        friend.invites.delete(had.id);
        host.invited.delete(had.id);
        const old = lines.get(had.id);
        if (old) old.ch.stop(false);
        lines.delete(had.id);
        if (link) link.forget(had.id.slice(0, 12));
      }
      const e = { id, secret: String(secret), created: new Date().toISOString(), met: String(from || "friend").slice(0, 40), players: { [cid]: Number(pid) } };
      const peer = { name: String(name || "").slice(0, 32) };
      if (first) d.hosting.push({ ...e, code: "", careerId: cid, careerName: careerName(s), friend: peer });
      else d.joined.push({ ...e, host: peer });
      ctx.data.saveNow();
      const made = entryById(id);
      startNet().then(() => open(made, first ? "host" : "friend"));
      log.info(`co-op: met ${peer.name || "somebody"} in a career together (${id})`);
      return true;
    },
    ask: (what, q) => (what === "setName" ? setName(q) : calls[what] ? calls[what](q) : { ok: false }),
    /** our name for others, and how many knocks wait for a host */
    me: () => ({ name: nameNow(), waiting: data().knocks.length, noNet: !!(pool && pool.down) }),
    /** a short message over the direct link only: false when there is none (or it does not fit) */
    fast: (id, type, body) => !!(link && safe("fast", () => link.sendMsg(id.slice(0, 12), type, body), false)),
    /** send a message to the other side of a pairing; resolves true once delivered */
    send: (id, type, body) => {
      const l = lines.get(id);
      return l ? l.ch.send(type, body) : Promise.resolve(false);
    },
    /** the friend side of a pairing: open the local game port for Rocket League to join */
    openJoin: (id) => (link ? link.openJoin(id.slice(0, 12)) : Promise.resolve(false)),
    linked: (id) => !!(link && link.linked(id.slice(0, 12))),
  });

  ctx.events.on("core:stopping", () => {
    closing = true;
    safe("stop", () => stopNet());
  });
  setTimeout(() => startNet().catch((e) => log.warn("co-op: " + (e && e.message))), 0);
  log.info("ready");
  return { _internal: { view, lines, get link() { return link; }, get pool() { return pool; }, ensureFriendPlayer, startNet, stopNet } };
};
