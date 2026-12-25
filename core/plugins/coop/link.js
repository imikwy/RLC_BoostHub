// @ts-check
"use strict";

/**
 * The direct link between two hubs (ported from RL Duo's tunnel.rs), one UDP socket for every pairing.
 *
 * Packets: "BH" | type (1) | pairing id (6) | body
 *   1 HELLO  sealed { at, role }        both sides send it to all of the other's addresses at once (hole punching);
 *   2 ACK    sealed { at }              the first good one from an address makes it the peer's address
 *   4 PING   sealed { at }              every 2 s; nothing heard for 20 s = gone
 *   6 PONG   sealed { at, ping }        the answer to a PING (its `at` back): the round trip, for the log
 *   3 DATA   raw game packet            only from the peer's address, only once it said HELLO (the game's own packets
 *                                       are not ours to change; who may send them is what matters)
 * Sealed with the pairing's link key: only a side with the code gets in. Times older than 60 s are refused (replay).
 *
 * The game tunnel (as in RL Duo):
 *   host   per friend, a socket on 127.0.0.1 connected to the host's Rocket League (LAN server, port 7777):
 *          DATA from the friend -> into the game; the game's answers -> DATA to the friend
 *   friend a socket on 127.0.0.1:<game port> the friend's Rocket League joins ("start 127.0.0.1:7777/?Lan"):
 *          the game's packets -> DATA to the host; DATA from the host -> back to the game
 */

const dgram = require("dgram");
const os = require("os");
const { EventEmitter } = require("events");
const C = require("./crypto");
const NET = require("./net");

const T = { HELLO: 1, ACK: 2, DATA: 3, PING: 4, MSG: 5, PONG: 6 };
/** how often the link says how it goes while game data flows (round trip, packets, gaps) */
const REPORT_MS = 30 * 1000;
/** a gap in the game data this long is one the player feels (a stutter) */
const GAP_MS = 120;
/** a message over the link must fit one packet (bigger ones go over the relays only) */
const MSG_MAX = 1100;
/** does a message fit one packet? (what sealing it adds: a time, nonce, tag, the packet's head) */
const fits = (type, body) => Buffer.byteLength(JSON.stringify({ at: 1e13, type, body }) || "", "utf8") + 64 <= MSG_MAX;
const PUNCH_MS = 300;
const PUNCH_FOR_MS = 120 * 1000;
const PING_MS = 2000;
const GONE_MS = 20 * 1000;
/** the friend moves to the host's other path only when nothing came on the current one for this long */
const PATH_QUIET_MS = 4000;
/** the host waits longer, so that never both move at once; a greeting tells sooner that the friend has started again */
const HOST_QUIET_MS = 10 * 1000;
const RESTART_MS = 3000;
const FRESH_MS = 60 * 1000;
const GAME_PORT = 7777;
/** what binding "::" says on a PC without IPv6 */
const NO_V6 = new Set(["EAFNOSUPPORT", "EADDRNOTAVAIL", "EPROTONOSUPPORT", "EINVAL"]);

/** the hub goes before other programs while a game together runs, and for this long after its last packet */
const AHEAD_MS = 60 * 1000;

/**
 * This process before the normal ones (true) or as it was. Rocket League and the bots take every core while a series
 * loads, and the game's packets then waited in our queue: that is ping for the friend. The link itself needs almost
 * nothing, so nobody loses by it.
 * @param {boolean} on
 */
function goAhead(on) {
  try {
    const { PRIORITY_NORMAL, PRIORITY_ABOVE_NORMAL } = os.constants.priority;
    const now = os.getPriority();
    if (on ? now === PRIORITY_NORMAL : now === PRIORITY_ABOVE_NORMAL) os.setPriority(on ? PRIORITY_ABOVE_NORMAL : PRIORITY_NORMAL);
  } catch (e) {
    /* not allowed here: as always */
  }
}

/** a period of the link's numbers */
function newQuality(now) {
  return { since: now, in: 0, out: 0, last: 0, gaps: 0, longest: 0, rtt: [] };
}
/** a game packet came: a pause before it longer than GAP_MS is a stutter (only while packets flow) */
function inbound(q, now) {
  if (!q) return;
  if (q.last && now - q.last > GAP_MS && now - q.last < GONE_MS) {
    q.gaps++;
    q.longest = Math.max(q.longest, now - q.last);
  }
  q.last = now;
  q.in++;
}

const idOf = (hexId) => Buffer.from(String(hexId).slice(0, 12), "hex");
function packet(type, id6, body) {
  return Buffer.concat([Buffer.from("BH"), Buffer.from([type]), id6, body || Buffer.alloc(0)]);
}

class Link extends EventEmitter {
  /**
   * @param {{ port?: number, gamePort?: number, log?: any, now?: () => number, stunServers?: string[], dns?: any }} [o]
   */
  constructor(o = {}) {
    super();
    this.first = false;
    this.goAhead = o.goAhead || goAhead;
    this.port = o.port == null ? 7790 : o.port;
    this.gamePort = o.gamePort || GAME_PORT;
    this.log = o.log || { info() {}, warn() {}, debug() {} };
    this.now = o.now || Date.now;
    this.skew = 0;
    this.stunServers = o.stunServers;
    this.dns = o.dns;
    this.sock = null;
    this.v4 = false; // the socket speaks IPv4 only
    /** @type {Map<string, any>} pairing id (hex 12) -> peer */
    this.peers = new Map();
    this.timer = null;
    this.forward = null; // UPnP mapping
  }

  /** what this PC's clock is off by (relays.js): both sides stamp and check their packets by the right time */
  setClock(off) {
    this.skew = Number(off) || 0;
  }
  time() {
    return this.now() + this.skew;
  }

  /** bind the socket (the given port, else any free one); resolves the port */
  start() {
    this.stopped = false;
    return new Promise((resolve, reject) => {
      // one socket for IPv4 and IPv6. A PC without IPv6 (switched off in Windows, some networks) has no such socket: there
      // was no link at all then, and nobody could join a match; IPv4 alone carries it as well
      const bind = (port, fallback, v4 = false) => {
        const s = dgram.createSocket(v4 ? { type: "udp4" } : { type: "udp6", ipv6Only: false });
        s.once("error", (e) => {
          s.close();
          if (!v4 && NO_V6.has(String(/** @type {any} */ (e).code))) {
            this.log.info(`link: no IPv6 on this PC (${/** @type {any} */ (e).code}), it goes over IPv4`);
            bind(port, fallback, true);
          } else if (fallback) bind(0, false, v4);
          else reject(e);
        });
        s.bind(port, () => {
          s.removeAllListeners("error");
          // stopped while the port was being opened: nobody would ever close this socket
          if (this.stopped) {
            s.on("error", () => {});
            s.close();
            return resolve(port);
          }
          s.on("error", (e) => this.log.warn("link socket: " + (e && e.message)));
          s.on("message", (buf, rinfo) => this.onPacket(buf, rinfo));
          this.sock = s;
          this.v4 = v4;
          this.port = s.address().port;
          this.timer = setInterval(() => this.tick(), PUNCH_MS);
          this.timer.unref && this.timer.unref();
          resolve(this.port);
        });
      };
      bind(this.port, this.port !== 0);
    });
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    for (const p of this.peers.values()) this.closeGame(p);
    this.peers.clear();
    this.ahead(this.now());
    if (this.forward) this.forward.remove();
    this.forward = null;
    try {
      this.sock && this.sock.close();
    } catch (e) {
      /* closed */
    }
    this.sock = null;
  }

  /** where the other side can try us: STUN, UPnP (unless `upnp` is false), IPv6, LAN */
  async addresses({ upnp = true } = {}) {
    const found = [];
    const pub = await NET.stun({ send: (b, port, host) => this.out(b, port, host), dns: this.dns }, this.stunServers).catch(() => null);
    if (upnp && !this.forward) this.forward = await NET.upnpForward(this.port).catch(() => null);
    if (this.forward) found.push(this.forward.addr);
    if (pub) found.push(pub);
    return NET.candidates(this.port, found);
  }

  /**
   * Know a pairing: its id, its link key, our role, the other side's addresses (try them all now).
   * Calling it again with new addresses punches again.
   */
  connect(id, key, role, addrs) {
    let p = this.peers.get(id);
    if (!p) {
      p = { id, id6: idOf(id), key, role, addr: null, heard: 0, punch: [], until: 0, game: null, gameFrom: null, pingAt: 0, q: newQuality(this.now()) };
      this.peers.set(id, p);
    }
    p.key = key;
    p.punch = (addrs || []).map(NET.parseAddr).filter(Boolean);
    p.until = this.now() + PUNCH_FOR_MS;
    // punch only while not linked: the other side's state comes again and again (every heartbeat), and a hello to
    // all of its addresses each time made it hear us on IPv4 and IPv6 at once and swap its path every few seconds
    // (ikwy and champ: dozens of "now via" a minute, the game's packets lost on the way)
    if (!this.linked(id)) this.hello(p);
    return p;
  }

  forget(id) {
    const p = this.peers.get(id);
    if (!p) return;
    this.closeGame(p);
    this.peers.delete(id);
  }

  /**
   * A message to the other side over the link (sealed like every link packet): party invites and answers arrive in
   * a fraction of a second instead of the relays' seconds to minutes. Returns false when not linked or too big
   * (the caller sends it over the relays anyway: the receiver drops the second copy).
   */
  sendMsg(id, type, body) {
    const p = this.peers.get(id);
    if (!p || !this.linked(id)) return false;
    const buf = this.sealed(p, T.MSG, { at: this.time(), type, body });
    if (buf.length > MSG_MAX) return false;
    this.sendTo(buf, p.addr);
    return true;
  }

  /** is this pairing linked right now */
  linked(id) {
    const p = this.peers.get(id);
    return !!p && !!p.addr && this.now() - p.heard < GONE_MS;
  }

  sealed(p, type, obj) {
    return packet(type, p.id6, C.seal(p.key, JSON.stringify(obj), `link:${p.id}:${type}`));
  }
  sendTo(buf, a) {
    if (!this.sock) return;
    try {
      this.out(buf, a.port, NET.sendIp(a.ip));
    } catch (e) {
      /* unreachable family etc.: the other addresses still go */
    }
  }
  /** onto the wire; ip as NET.sendIp writes it. An IPv4 socket takes the plain address, and nothing goes to an IPv6 one */
  out(buf, port, ip) {
    if (!this.v4) return this.sock.send(buf, port, ip);
    const plain = String(ip).replace(/^::ffff:/i, "");
    if (!plain.includes(":")) this.sock.send(buf, port, plain);
  }
  hello(p) {
    const b = this.sealed(p, T.HELLO, { at: this.time(), role: p.role });
    for (const a of p.punch) this.sendTo(b, a);
  }

  /** does a game together run now (or one that starts)? the hub goes ahead then */
  ahead(now) {
    let on = false;
    for (const p of this.peers.values()) if (now - Math.max(p.asked || 0, p.flow || 0) < AHEAD_MS) on = true;
    if (on === this.first) return;
    this.first = on;
    this.goAhead(on);
  }

  tick() {
    const now = this.now();
    this.ahead(now);
    for (const p of this.peers.values()) {
      if (!this.linked(p.id) && p.punch.length && now < p.until) this.hello(p);
      if (p.q && now - p.q.since >= REPORT_MS) this.report(p, now);
      if (p.addr) {
        if (now - p.heard > GONE_MS) {
          this.log.info(`link ${p.id}: gone`);
          p.addr = null;
          this.emit("down", p.id);
        } else if (now - p.pingAt >= PING_MS) {
          p.pingAt = now;
          this.sendTo(this.sealed(p, T.PING, { at: this.time() }), p.addr);
        }
      }
    }
  }

  onPacket(buf, rinfo) {
    if (NET.onStunReply(buf)) return;
    if (buf.length < 9 || buf[0] !== 0x42 || buf[1] !== 0x48) return;
    const type = buf[2];
    const id = buf.subarray(3, 9).toString("hex");
    const p = this.peers.get(id);
    if (!p) return;
    const from = { ip: String(rinfo.address).replace(/^::ffff:/i, ""), port: rinfo.port };
    const same = p.addr && p.addr.ip === from.ip && p.addr.port === from.port;
    const key = `${from.ip}|${from.port}`;
    if (type === T.DATA) {
      // game data is not sealed: only from an address the peer proved with a sealed packet lately (any of them: the
      // two sides may send on different paths, IPv4 one way and IPv6 the other)
      const at = p.via && p.via.get(key);
      if (!same && !(at && this.now() - at < GONE_MS)) return;
      p.heard = this.now();
      if (same) p.addrAt = this.now();
      inbound(p.q, this.now());
      p.flow = this.now();
      this.toGame(p, buf.subarray(9));
      return;
    }
    const body = C.open(p.key, buf.subarray(9), `link:${p.id}:${type}`);
    if (!body) return;
    let m;
    try {
      m = JSON.parse(body.toString("utf8"));
    } catch (e) {
      return;
    }
    if (!m || Math.abs(this.time() - Number(m.at)) > FRESH_MS) return;
    // a sealed packet proves the sender: its address is the peer's (the key only it and we have)
    p.via = p.via || new Map();
    p.via.set(key, this.now());
    if (p.via.size > 8) for (const [k, t] of p.via) if (this.now() - t > GONE_MS) p.via.delete(k);
    if (!p.addr || (!same && this.now() - p.heard > GONE_MS)) {
      p.addr = from;
      p.addrAt = this.now();
      this.log.info(`link ${p.id}: up via ${NET.fmtAddr(from.ip, from.port)}`);
      p.heard = this.now();
      this.emit("up", p.id, NET.fmtAddr(from.ip, from.port));
    } else if (same) {
      p.addrAt = this.now();
    } else if (p.role === "friend" && this.now() - (p.addrAt || 0) > PATH_QUIET_MS) {
      // the host talks to us from another of its addresses (e.g. it picked our IPv6, we picked its IPv4): the friend
      // takes the one the host uses, so both send on the same path. Before, each kept its first pick, ignored the
      // other's packets, and the link went "gone" every 20 s ("no answer from the host" for the game). Only the friend
      // moves: if both did, their pings crossed and they swapped paths forever.
      this.log.info(`link ${p.id}: now via ${NET.fmtAddr(from.ip, from.port)} (the host's path)`);
      p.addr = from;
      p.addrAt = this.now();
    } else if (p.role === "host" && this.now() - (p.addrAt || 0) > (type === T.HELLO ? RESTART_MS : HOST_QUIET_MS)) {
      // the friend has a new address: their hub started again, or their router gave them another port. Everything they
      // sent was heard, so the link never went "gone", and all we said went to the old one for the rest of the evening
      this.log.info(`link ${p.id}: now via ${NET.fmtAddr(from.ip, from.port)} (the friend's new address)`);
      p.addr = from;
      p.addrAt = this.now();
    }
    p.heard = this.now();
    if (type === T.HELLO) this.sendTo(this.sealed(p, T.ACK, { at: this.time() }), from);
    // the round trip: a PING is answered with its own time, the answer says how long it took
    if (type === T.PING) this.sendTo(this.sealed(p, T.PONG, { at: this.time(), ping: Number(m.at) || 0 }), from);
    if (type === T.PONG && Number(m.ping) > 0 && p.q) p.q.rtt.push(Math.max(0, this.time() - Number(m.ping)));
    if (type === T.MSG && typeof m.type === "string") this.emit("message", p.id, m.type, m.body);
  }

  // ------------------------------------------------------------------ the game tunnel

  /** which side of a match this hub is for a peer: the pairing's role, unless a match said otherwise (either side of
   *  a pairing can host: the one who made the code is not always the one whose game is the server) */
  gameRoleOf(p) {
    return p.gameRole || p.role;
  }

  /** host of a match: the peer's game data goes to our Rocket League's LAN server (a join port of ours goes) */
  openHost(id) {
    const p = this.peers.get(id);
    if (!p) return false;
    p.asked = this.now();
    if (p.gameRole !== "host") {
      this.closeGame(p);
      p.gameRole = "host";
    }
    return true;
  }

  /** friend: open 127.0.0.1:<gamePort> for the friend's Rocket League to join */
  openJoin(id) {
    // both games on this PC (a test with two of them, bakkesmod/src/twin.h): the host's own port is right here
    if (process.env.BOOSTHUB_TWIN) return true;
    const p = this.peers.get(id);
    if (p) p.asked = this.now();
    if (p && this.gameRoleOf(p) !== "friend") {
      this.closeGame(p);
      p.gameRole = "friend";
    }
    if (!p || p.game) return Promise.resolve(!!p);
    // one match at a time: a tunnel to another host (an earlier match) still holds the port; it goes, so the game
    // reaches this host and not the last one
    for (const o of this.peers.values()) if (o !== p && this.gameRoleOf(o) === "friend" && o.game) {
      this.log.info(`link ${o.id}: game port closed (now for ${id})`);
      this.closeGame(o);
    }
    return new Promise((resolve) => {
      const g = dgram.createSocket("udp4");
      g.once("error", (e) => {
        this.log.warn(`link ${id}: game port ${this.gamePort}: ${e && e.message}`);
        resolve(false);
      });
      g.bind(this.gamePort, "127.0.0.1", () => {
        g.removeAllListeners("error");
        g.on("error", () => {});
        g.on("message", (data, r) => {
          p.gameFrom = { port: r.port, ip: r.address };
          if (p.q) p.q.out++;
          if (p.addr) this.sendTo(packet(T.DATA, p.id6, data), p.addr);
        });
        p.game = g;
        resolve(true);
      });
    });
  }

  /** a game packet from the other side */
  toGame(p, data) {
    if (this.gameRoleOf(p) === "host") {
      // host: one socket per friend, towards our Rocket League's LAN server
      if (!p.game) {
        const g = dgram.createSocket("udp4");
        g.on("error", () => {});
        g.on("message", (d) => {
          if (p.q) p.q.out++;
          if (p.addr) this.sendTo(packet(T.DATA, p.id6, d), p.addr);
        });
        g.connect(this.gamePort, "127.0.0.1");
        p.game = g;
        p.gameReady = new Promise((r) => g.once("connect", r));
      }
      p.gameReady.then(() => {
        try {
          p.game && p.game.send(data);
        } catch (e) {
          /* not connected yet */
        }
      });
      return;
    }
    // friend: back to the game client that last sent to our port
    if (p.game && p.gameFrom) p.game.send(data, p.gameFrom.port, p.gameFrom.ip);
  }

  /** one line on how the link goes, while game data flowed in the last period (the round trip, the rate, stutters) */
  report(p, now) {
    const q = p.q;
    const secs = Math.max(1, (now - q.since) / 1000);
    if (q.in > 0 || q.out > 0) {
      const rtt = q.rtt.length ? q.rtt.slice().sort((a, b) => a - b) : [];
      const mid = rtt.length ? rtt[Math.floor(rtt.length / 2)] : null;
      const worst = rtt.length ? rtt[rtt.length - 1] : null;
      this.log.info(
        `link ${p.id}: round trip ${mid == null ? "?" : mid + " ms"} (worst ${worst == null ? "?" : worst + " ms"}), game ${Math.round(q.in / secs)}/s in, ${Math.round(q.out / secs)}/s out, ` +
          `${q.gaps} stutter(s) over ${GAP_MS} ms (longest ${q.longest} ms)${p.addr ? ` via ${NET.fmtAddr(p.addr.ip, p.addr.port)}` : ""}`
      );
    }
    p.q = newQuality(now);
  }

  closeGame(p) {
    try {
      p.game && p.game.close();
    } catch (e) {
      /* closed */
    }
    p.game = null;
    p.gameFrom = null;
  }
}

module.exports = { Link, T, GAME_PORT, PUNCH_FOR_MS, GONE_MS, GAP_MS, AHEAD_MS, fits };
