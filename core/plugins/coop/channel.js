// @ts-check
"use strict";

/**
 * One pairing's line over the relays (host <-> one friend). Everything in it is sealed with the pairing's key; the
 * relays see a topic tag, public keys, times and ciphertext.
 *
 *  - state   each side's current state (online, name, where it can be reached for the direct link), a replaceable
 *            event (kind 30078) the relays keep: who comes online later still sees the last one. Sent again every
 *            HEARTBEAT_MS while online; older than OFFLINE_MS counts as offline.
 *  - message one-off messages (kind 20078, ephemeral: relayed, not stored), each resent until the other side acks it.
 *
 * Binding: the first state of the other role tells each side the other's key (the code proves they may); the relays
 * keep states, so it works even when the two are not online at the same time. From then on only that key counts.
 */

const { EventEmitter } = require("events");
const nodeCrypto = require("crypto");
const C = require("./crypto");
const CODE = require("./code");
const R = require("./relays");

const KIND_STATE = 30078;
const KIND_MSG = 20078;
const HEARTBEAT_MS = 90 * 1000;
const OFFLINE_MS = 4 * 60 * 1000;
/** a state this much later than announced is missing */
const LATE_MS = 15 * 1000;
const RESEND_MS = 3000;
const RESEND_TRIES = 12;

class Channel extends EventEmitter {
  /**
   * @param {{ pool: any, secret: Buffer, key: Buffer, role: "host"|"friend", peer?: string|null, now?: () => number, heartbeatMs?: number, resendMs?: number }} o
   *   secret: the pairing's secret (from the code); key: this hub's Nostr secret key; peer: the other side's public key once known
   */
  constructor(o) {
    super();
    this.pool = o.pool;
    this.role = o.role;
    this.key = o.key;
    this.me = C.hex(C.publicKey(o.key));
    this.peer = o.peer || null;
    this.now = o.now || (() => (o.pool && o.pool.now ? o.pool.now() : Date.now()));
    this.d = CODE.derive(o.secret);
    this.heartbeatMs = o.heartbeatMs || HEARTBEAT_MS;
    this.resendMs = o.resendMs || RESEND_MS;
    this.mine = null; // our state, re-sent with every heartbeat
    this.theirs = null; // the other side's last state
    this.pending = new Map(); // msg id -> { e, tries, timer }
    this.got = new Map(); // msg ids already handed on
    this.beat = null;
    this.watch = null;
    this.wasOnline = false;
    /** the direct link's word, when there is one: () => the other PC answers there right now @type {null | (() => boolean)} */
    this.direct = null;
    /** when the link was last seen up */
    this.linkedAt = 0;
  }

  start() {
    this.pool.listen(this.d.topic, [KIND_STATE], [KIND_MSG]);
    this.onEvent = (e) => this.handle(e);
    this.pool.on("event", this.onEvent);
    // the relays were away and are back: the other side hears from us now, not with the next heartbeat
    let up = this.pool.connected;
    this.onStatus = (/** @type {any} */ on) => {
      // not everybody's line in the same moment: a host may have a hundred
      if (on && !up) {
        const again = setTimeout(() => this.onEvent && this.mine && this.mine.online !== false && this.beat && this.setState(this.mine), Math.random() * 2000);
        again.unref && again.unref();
      }
      up = on;
    };
    this.pool.on("status", this.onStatus);
    // our clock was wrong: our state again with the right time on it
    this.onClock = () => this.onEvent && this.mine && this.setState(this.mine);
    this.pool.on("clock", this.onClock);
    this.watch = setInterval(() => this.checkOnline(), 15000);
    this.watch.unref && this.watch.unref();
    return this;
  }

  stop(offline = true) {
    if (offline && this.mine) this.setState({ ...this.mine, online: false });
    clearInterval(this.beat);
    this.beat = null;
    clearInterval(this.watch);
    for (const p of this.pending.values()) clearTimeout(p.timer);
    this.pending.clear();
    this.pool.unlisten(this.d.topic);
    if (this.onEvent) this.pool.off("event", this.onEvent);
    if (this.onStatus) this.pool.off("status", this.onStatus);
    if (this.onClock) this.pool.off("clock", this.onClock);
  }

  seal(obj, kind) {
    return C.seal(this.d.relay, Buffer.from(JSON.stringify(obj), "utf8"), `${this.d.topic}:${kind}`).toString("base64");
  }
  unseal(content, kind) {
    const b = C.open(this.d.relay, Buffer.from(String(content), "base64"), `${this.d.topic}:${kind}`);
    if (!b) return null;
    try {
      return JSON.parse(b.toString("utf8"));
    } catch (e) {
      return null;
    }
  }

  /** publish our state (and keep sending it while online) */
  setState(state) {
    this.mine = { ...state };
    const body = { v: 1, t: "state", role: this.role, ...state, beat: this.heartbeatMs, at: this.now() };
    const e = R.event(this.key, KIND_STATE, [["d", this.d.topic]], this.seal(body, KIND_STATE), this.now());
    this.pool.publish(e);
    clearInterval(this.beat);
    if (state.online !== false) {
      this.beat = setInterval(() => this.setState(this.mine), this.heartbeatMs);
      this.beat.unref && this.beat.unref();
    }
  }

  /** send a message; resolves true once the other side has it, false after the last try */
  send(type, body) {
    const id = nodeCrypto.randomBytes(8).toString("hex");
    const msg = { v: 1, t: "msg", id, type, body: body === undefined ? null : body, at: this.now() };
    const e = R.event(this.key, KIND_MSG, [["d", this.d.topic]], this.seal(msg, KIND_MSG), this.now());
    return new Promise((resolve) => {
      const p = { e, tries: 0, timer: null, resolve };
      const go = () => {
        if (p.tries++ >= RESEND_TRIES) {
          this.pending.delete(id);
          return resolve(false);
        }
        this.pool.publish(p.e);
        p.timer = setTimeout(go, this.resendMs);
        p.timer.unref && p.timer.unref();
      };
      this.pending.set(id, p);
      go();
    });
  }

  ack(id) {
    const msg = { v: 1, t: "ack", id, at: this.now() };
    this.pool.publish(R.event(this.key, KIND_MSG, [["d", this.d.topic]], this.seal(msg, KIND_MSG), this.now()));
  }

  handle(e) {
    if (!e || e.pubkey === this.me || !Array.isArray(e.tags) || !e.tags.some((t) => t[0] === "d" && t[1] === this.d.topic)) return;
    if (e.kind !== KIND_STATE && e.kind !== KIND_MSG) return;
    const body = this.unseal(e.content, e.kind);
    if (!body || body.v !== 1) return; // not sealed with this pairing's key: someone without the code
    if (this.peer && e.pubkey !== this.peer) return;
    if (body.t === "state") {
      if (body.role === this.role) return;
      if (!this.peer) {
        // the first state of the other role binds: the friend learns the host's key, the host the friend's. The
        // relays keep states, so a friend who enters the code while the host is offline is seen once the host is on.
        this.bind(e.pubkey);
      }
      // an older copy from a slower relay (one from the future is from a clock that was wrong: it does not count)
      if (this.theirs && this.theirs.at > body.at && this.theirs.at < this.now() + LATE_MS) return;
      this.theirs = body;
      this.emit("state", body);
      this.checkOnline();
      return;
    }
    if (body.t === "ack") {
      const p = this.pending.get(body.id);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(body.id);
        p.resolve(true);
      }
      return;
    }
    if (body.t === "msg" && typeof body.id === "string") {
      if (!this.peer) return; // messages only once both know each other (states come first)
      this.ack(body.id);
      if (this.got.has(body.id)) return;
      this.got.set(body.id, this.now());
      if (this.got.size > 500) this.got.delete(this.got.keys().next().value);
      this.emit("message", body.type, body.body, body);
    }
  }

  bind(pub) {
    this.peer = pub;
    this.emit("bound", pub);
  }

  /** is the other side online now: a fresh state that says so, or the direct link answers (the relays may be away for a while) */
  get online() {
    const s = this.theirs;
    if (!s || s.online === false) return false;
    if (this.direct && this.direct()) return (this.linkedAt = this.now()), true;
    const age = this.now() - Number(s.at || 0);
    // the link was up and is gone, and the state that was due since did not come either: their PC is off or the hub
    // crashed. Two signs: no need for the long wait that forgives the relays (everybody would wait for them that long)
    if (this.linkedAt && Number(s.beat) > 0 && age > Number(s.beat) + LATE_MS && this.now() - this.linkedAt > LATE_MS) return false;
    return age < OFFLINE_MS;
  }
  checkOnline() {
    const on = this.online;
    if (on !== this.wasOnline) {
      this.wasOnline = on;
      this.emit("online", on);
    }
  }
}

module.exports = { Channel, KIND_STATE, KIND_MSG, HEARTBEAT_MS, OFFLINE_MS };
