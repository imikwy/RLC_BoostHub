// @ts-check
"use strict";

/**
 * Nostr, as much as co-op needs (NIP-01): signed events, and a pool of public relays used together.
 *
 *  - event(secret, kind, tags, content): a signed event { id, pubkey, created_at, kind, tags, content, sig }
 *  - valid(ev): the id and the BIP-340 signature check out
 *  - Pool: keeps one WebSocket per relay open (reconnects with backoff), sends every event to all of them, keeps
 *    the subscriptions on every relay (again after a reconnect) and hands each event on once, however many relays
 *    deliver it. A relay that refuses or drops does not matter as long as one works.
 *  - the time: a PC whose clock is minutes off was seen as online, but nothing it said arrived (relays drop live
 *    messages that look old, and we ask for none from before our start). Every relay names the time when we connect:
 *    now() is ours corrected by it, and everything co-op stamps or compares uses that.
 */

const { EventEmitter } = require("events");
const C = require("./crypto");
const ws = require("./ws");

/** public relays with a good record; settings can replace the list */
// relay.damus.io bans keys after a burst of messages and offchain.pub takes only keys in its web of trust (both seen in
// the first live test, 16 Dec 2026): left out
const DEFAULT_RELAYS = ["wss://nos.lol", "wss://relay.primal.net", "wss://nostr.mom", "wss://relay.snort.social"];

function serialize(e) {
  return JSON.stringify([0, e.pubkey, e.created_at, e.kind, e.tags, e.content]);
}

/** a signed event */
function event(secret, kind, tags, content, now = Date.now()) {
  const e = { pubkey: C.hex(C.publicKey(secret)), created_at: Math.floor(now / 1000), kind, tags: tags || [], content: String(content || "") };
  const id = C.sha256(Buffer.from(serialize(e), "utf8"));
  return { id: C.hex(id), ...e, sig: C.hex(C.sign(id, secret)) };
}

/** the event is well formed, its id is its hash and its signature is good */
function valid(e) {
  try {
    if (!e || typeof e !== "object" || typeof e.id !== "string" || typeof e.pubkey !== "string" || typeof e.sig !== "string") return false;
    if (!Number.isInteger(e.created_at) || !Number.isInteger(e.kind) || !Array.isArray(e.tags) || typeof e.content !== "string") return false;
    const id = C.hex(C.sha256(Buffer.from(serialize(e), "utf8")));
    return id === e.id && C.verify(C.fromHex(id), C.fromHex(e.pubkey), C.fromHex(e.sig));
  } catch (err) {
    return false;
  }
}

/** our clock counts as right when it is this close to the relays' */
const CLOCK_MS = 5000;

/** topics in one subscription */
const TOPICS = 40;

class Pool extends EventEmitter {
  /**
   * @param {{ relays?: string[], log?: any, connect?: typeof ws.connect, retryMs?: number }} [o]
   */
  constructor(o = {}) {
    super();
    this.urls = (o.relays && o.relays.length ? o.relays : DEFAULT_RELAYS).slice(0, 8);
    this.log = o.log || { info() {}, warn() {}, debug() {} };
    this.open = o.connect || ws.connect;
    this.retryMs = o.retryMs || 2000;
    /** @type {Map<string, { sock: any, ok: boolean, tries: number, timer: any }>} */
    this.conns = new Map();
    /** @type {Map<string, any[]>} subscription id -> filters */
    this.subs = new Map();
    this.seen = new Map(); // event id -> time (dedupe)
    this.keep = new Map(); // kind:d -> our latest replaceable event, sent again to every relay that (re)connects
    this.stopped = false;
    this.ping = null;
    /** what our clock is off by (ms to add) */
    this.skew = 0;
    this.clock = o.now || Date.now;
    /** a clock nobody can set */ this.steady = o.steady || (() => performance.now());
    /** @type {{ wall: number, steady: number } | null} */ this.seenClock = null;
    /** @type {Map<string, number>} what each relay says it is off by */ this.offs = new Map();
  }
  /** the time, right even when this PC's clock is not */
  now() {
    return this.clock() + this.skew;
  }
  /**
   * Did somebody set this PC's clock (or Windows, by itself)? Then what we know about it is old: every relay is asked
   * again, by connecting anew. After a long sleep it looks the same, and connecting anew is right there too.
   */
  watchClock() {
    const wall = this.clock(), steady = this.steady();
    const last = this.seenClock;
    this.seenClock = { wall, steady };
    if (!last || Math.abs(wall - last.wall - (steady - last.steady)) < CLOCK_MS) return false;
    this.offs.clear();
    for (const c of this.conns.values()) if (c.ok) c.sock.end("this PC's clock was set");
    return true;
  }
  /** a relay named the time @param {string} url @param {number} date */
  told(url, date) {
    if (!date) return;
    this.offs.set(url, date - this.clock());
    // the middle one: a relay with a wrong clock of its own does not count
    const all = [...this.offs.values()].sort((a, b) => a - b);
    const mid = all[Math.floor((all.length - 1) / 2)];
    const off = Math.abs(mid) < CLOCK_MS ? 0 : mid;
    if (Math.abs(off - this.skew) < CLOCK_MS) return;
    const by = off - this.skew;
    this.skew = off;
    // what lies ready has the wrong time on it: those it belongs to say it again ("clock")
    this.keep.clear();
    for (const t of (this.topics || new Map()).values()) t.since += Math.round(by / 1000);
    if (this.topics) this.regroup();
    this.log.info(`co-op: this PC's clock is ${Math.abs(Math.round(off / 1000))} s ${off > 0 ? "behind" : "ahead"}, co-op goes by the right time`);
    this.emit("clock", off);
  }
  start() {
    this.stopped = false;
    for (const url of this.urls) this.dial(url);
    this.watchClock();
    this.ping = setInterval(() => {
      if (this.watchClock()) return;
      for (const c of this.conns.values()) if (c.ok) c.sock.ping();
      const cut = Date.now() - 10 * 60 * 1000;
      for (const [id, at] of this.seen) if (at < cut) this.seen.delete(id);
    }, 30000);
    this.ping.unref && this.ping.unref();
    return this;
  }
  stop() {
    this.stopped = true;
    clearInterval(this.ping);
    clearTimeout(this.grouping);
    for (const c of this.conns.values()) {
      clearTimeout(c.timer);
      try {
        c.sock && c.sock.close();
      } catch (e) {
        /* gone */
      }
    }
    this.conns.clear();
  }
  /** how many relays are connected now */
  get connected() {
    let n = 0;
    for (const c of this.conns.values()) if (c.ok) n++;
    return n;
  }
  /** none is connected and each one has failed at least once: our own internet, most likely */
  get down() {
    return !this.connected && this.conns.size > 0 && [...this.conns.values()].every((c) => c.tries > 0);
  }
  dial(url) {
    if (this.stopped) return;
    const prev = this.conns.get(url);
    const c = { sock: null, ok: false, tries: prev ? prev.tries : 0, timer: null };
    this.conns.set(url, c);
    const s = this.open(url, { timeoutMs: 8000 });
    c.sock = s;
    s.on("open", () => {
      c.ok = true;
      c.tries = 0;
      this.log.debug(`relay ${url}: connected`);
      this.told(url, s.date);
      for (const [sid, filters] of this.subs) s.send(JSON.stringify(["REQ", sid, ...filters]));
      for (const e of this.keep.values()) s.send(JSON.stringify(["EVENT", e]));
      this.emit("status", this.connected);
    });
    s.on("message", (text) => this.onMessage(url, text));
    s.on("close", (why) => {
      const was = c.ok;
      c.ok = false;
      if (was) this.emit("status", this.connected);
      if (this.stopped || this.conns.get(url) !== c) return;
      c.tries++;
      const wait = Math.min(60 * 1000, this.retryMs * 2 ** Math.min(8, c.tries - 1));
      this.log.debug(`relay ${url}: ${why}; again in ${Math.round(wait / 1000)} s`);
      c.timer = setTimeout(() => this.dial(url), wait);
      c.timer.unref && c.timer.unref();
    });
  }
  onMessage(url, text) {
    let m;
    try {
      m = JSON.parse(text);
    } catch (e) {
      return;
    }
    if (!Array.isArray(m)) return;
    if (m[0] === "EVENT" && m[2] && this.subs.has(m[1])) {
      const e = m[2];
      if (!e || typeof e.id !== "string" || this.seen.has(e.id)) return;
      if (!valid(e)) return;
      this.seen.set(e.id, Date.now());
      this.emit("event", e, m[1]);
    } else if (m[0] === "OK" && m[2] === false) {
      this.log.debug(`relay ${url} refused ${String(m[1]).slice(0, 8)}: ${m[3] || ""}`);
    } else if (m[0] === "NOTICE") {
      this.log.debug(`relay ${url}: ${String(m[1]).slice(0, 200)}`);
    }
  }
  /**
   * Listen to a topic. Many topics (a career with a hundred friends) share a few subscriptions: relays allow only some
   * for each connection. @param {string} topic @param {number[]} states kinds the relays keep @param {number[]} live kinds they only pass on
   */
  listen(topic, states, live) {
    this.topics = this.topics || new Map();
    this.topics.set(topic, { states, live, since: Math.floor(this.now() / 1000) - 120 });
    this.group();
  }
  unlisten(topic) {
    if (this.topics && this.topics.delete(topic)) this.group();
  }
  group() {
    if (this.grouping) return;
    this.grouping = setTimeout(() => {
      this.grouping = null;
      if (!this.stopped) this.regroup();
    }, 60);
  }
  regroup() {
    const all = [...this.topics];
    const n = Math.ceil(all.length / TOPICS);
    for (let i = 0; i < Math.max(n, this.groups || 0); i++) {
      const part = all.slice(i * TOPICS, (i + 1) * TOPICS);
      const sid = "t" + i;
      if (!part.length) {
        this.unsubscribe(sid);
        continue;
      }
      const ids = part.map(([t]) => t);
      const filters = [{ kinds: part[0][1].states, "#d": ids }, { kinds: part[0][1].live, "#d": ids, since: Math.min(...part.map(([, x]) => x.since)) }];
      if (JSON.stringify(this.subs.get(sid)) !== JSON.stringify(filters)) this.subscribe(filters, sid);
    }
    this.groups = n;
  }
  /** keep a subscription on every relay; returns its id */
  subscribe(filters, sid = "s" + Math.random().toString(36).slice(2, 10)) {
    this.subs.set(sid, filters);
    const msg = JSON.stringify(["REQ", sid, ...filters]);
    for (const c of this.conns.values()) if (c.ok) c.sock.send(msg);
    return sid;
  }
  unsubscribe(sid) {
    if (!this.subs.delete(sid)) return;
    for (const c of this.conns.values()) if (c.ok) c.sock.send(JSON.stringify(["CLOSE", sid]));
  }
  /** send an event to every connected relay; the number it went to */
  publish(e) {
    this.seen.set(e.id, Date.now()); // our own: never handed back to us
    // our state (replaceable): also for relays that are not connected yet, or come back later
    if (e.kind >= 30000 && e.kind < 40000) this.keep.set(`${e.kind}:${(e.tags.find((t) => t[0] === "d") || [])[1] || ""}`, e);
    const msg = JSON.stringify(["EVENT", e]);
    let n = 0;
    for (const c of this.conns.values()) if (c.ok && c.sock.send(msg)) n++;
    return n;
  }
}

module.exports = { event, valid, Pool, DEFAULT_RELAYS };
