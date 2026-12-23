// @ts-check
"use strict";

/**
 * One code for a whole career. The code's secret opens a "door" on the relays: the host leaves a card there (who it is),
 * everybody who enters the code knocks (their name). From the two public keys and the code's secret each of them and
 * the host work out a secret of their own (ECDH), and that is an ordinary pairing from then on (channel.js). So a code
 * can be sent to a hundred people, and none of them can read what another one and the host say to each other.
 *
 *   Door    the host's side: hears who knocks
 *   Knock   a friend's side: waits for the host's card (the relays keep it, the host need not be online)
 *   pairSecret(key, pub, door)  the same 16 bytes on both sides
 */

const { EventEmitter } = require("events");
const nodeCrypto = require("crypto");
const C = require("./crypto");
const CODE = require("./code");
const R = require("./relays");
const { KIND_STATE } = require("./channel");

const AGAIN_MS = 10 * 60 * 1000;

/** @param {Buffer} key our secret key @param {string} pub the other side's public key (hex, x only) @param {Buffer} door the code's secret */
function pairSecret(key, pub, door) {
  const e = nodeCrypto.createECDH("secp256k1");
  e.setPrivateKey(key);
  // the shared point's x is the same whichever of the two points with this x is taken
  const x = e.computeSecret(Buffer.from("02" + pub, "hex"));
  return C.deriveKey(Buffer.concat([x, door]), "pair").subarray(0, 16);
}

class Side extends EventEmitter {
  /** @param {{ pool: any, secret: Buffer, key: Buffer, now?: () => number }} o */
  constructor(o) {
    super();
    this.o = o;
    this.now = o.now || Date.now;
    this.d = CODE.derive(o.secret);
    this.me = C.hex(C.publicKey(o.key));
    this.role = "host";
    /** @type {any} */ this.card = null;
    /** @type {any} */ this.timer = null;
  }
  start() {
    this.sub = this.o.pool.subscribe([{ kinds: [KIND_STATE], "#d": [this.d.topic] }]);
    this.on1 = (/** @type {any} */ e) => this.handle(e);
    this.o.pool.on("event", this.on1);
    return this;
  }
  stop() {
    clearInterval(this.timer);
    if (this.sub) this.o.pool.unsubscribe(this.sub);
    if (this.on1) this.o.pool.off("event", this.on1);
  }
  /** what lies at the door for the other side; the relays keep it, now and then it is laid there again */
  leave(/** @type {any} */ card) {
    this.card = card;
    const go = () => {
      const body = { v: 1, t: "state", ...this.card, role: this.role, door: true, at: this.now() };
      const text = C.seal(this.d.relay, Buffer.from(JSON.stringify(body), "utf8"), `${this.d.topic}:${KIND_STATE}`).toString("base64");
      this.o.pool.publish(R.event(this.o.key, KIND_STATE, [["d", this.d.topic]], text, this.now()));
    };
    clearInterval(this.timer);
    go();
    this.timer = setInterval(go, AGAIN_MS);
    if (this.timer.unref) this.timer.unref();
  }
  handle(/** @type {any} */ e) {
    if (!e || e.kind !== KIND_STATE || e.pubkey === this.me || !Array.isArray(e.tags) || !e.tags.some((/** @type {any} */ t) => t[0] === "d" && t[1] === this.d.topic)) return;
    const b = C.open(this.d.relay, Buffer.from(String(e.content), "base64"), `${this.d.topic}:${KIND_STATE}`);
    if (!b) return; // without the code
    let body;
    try {
      body = JSON.parse(b.toString("utf8"));
    } catch (err) {
      return;
    }
    if (!body || body.v !== 1 || body.door !== true || body.role === this.role) return;
    this.emit("card", e.pubkey, { name: String(body.name || "").replace(/[\u0000-\u001f]/g, "").slice(0, 32), at: Number(body.at) || 0 });
  }
}

class Door extends Side {}
class Knock extends Side {
  constructor(/** @type {any} */ o) {
    super(o);
    this.role = "friend";
  }
}

module.exports = { Door, Knock, pairSecret };
