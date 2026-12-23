// @ts-check
"use strict";

/**
 * Big things from one hub to another over a line made for short messages: cut into parts, put together again,
 * checked. Over the direct link the parts are small and many are on their way at once; without a link they go over
 * the relays, bigger and one after the other.
 *
 *   p:head { x, kind, meta, n, len, sum }     a parcel comes: n parts, len bytes
 *   p:part { x, i, d }                        part i (base64)
 *   p:have { x, need } | { x, done } | { x, no }   what is still missing / all here / not wanted
 *
 * A Parcels object belongs to one line. `line.fast(type, body)` sends over the link, false when it is down;
 * `line.sure(type, body)` over the relays, resolves when it arrived.
 */

const crypto = require("crypto");

const FAST = 620; // bytes of a part over the link: with its wrapping it fits one packet
const SLOW = 24000; // over the relays
const WINDOW = 48; // parts on their way at once
const TICK_MS = 120;
const QUIET_MS = 30 * 1000; // nothing heard for this long: given up
const MAX_BYTES = 24 * 1024 * 1024;
const OPEN = 4;

const sum = (/** @type {Buffer} */ b) => crypto.createHash("sha1").update(b).digest("base64").slice(0, 16);

class Parcels {
  /** @param {{ fast: (type: string, body: any) => boolean, sure: (type: string, body: any) => Promise<boolean>, onParcel: (kind: string, data: Buffer, meta: any) => void, onProgress?: (kind: string, p: number) => void, now?: () => number }} line */
  constructor(line) {
    this.line = line;
    this.now = line.now || Date.now;
    /** @type {Map<string, any>} */ this.out = new Map();
    /** @type {Map<string, any>} */ this.in = new Map();
    /** @type {any} */ this.timer = null;
  }

  /** @param {string} kind @param {Buffer} data @param {any} [meta] @returns {Promise<boolean>} true once it is there */
  send(kind, data, meta) {
    const x = crypto.randomBytes(5).toString("hex");
    const fast = this.line.fast("p:hello", { x });
    const size = fast ? FAST : SLOW;
    const n = Math.max(1, Math.ceil(data.length / size));
    const head = { x, kind, meta: meta === undefined ? null : meta, n, len: data.length, size, sum: sum(data) };
    if (!fast) return this.slowly(head, data);
    return new Promise((resolve) => {
      this.out.set(x, { head, data, size, resolve, need: null, next: 0, at: this.now(), sent: 0, told: 0 });
      this.line.fast("p:head", head);
      this.run();
    });
  }

  /** without a link: part after part, each one confirmed by the relays' own way */
  async slowly(/** @type {any} */ head, /** @type {Buffer} */ data) {
    if (!(await this.line.sure("p:head", head))) return false;
    for (let i = 0; i < head.n; i++) {
      if (!(await this.line.sure("p:part", { x: head.x, i, d: data.subarray(i * head.size, (i + 1) * head.size).toString("base64") }))) return false;
    }
    return true;
  }

  run() {
    if (this.timer || !this.out.size) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
    if (this.timer.unref) this.timer.unref();
    this.tick();
  }

  tick() {
    const now = this.now();
    for (const [x, o] of this.out) {
      if (now - o.at > QUIET_MS) {
        this.out.delete(x);
        // the link went away under it: over the relays then
        this.slowly({ ...o.head, x: x + "r", size: SLOW, n: Math.max(1, Math.ceil(o.data.length / SLOW)) }, o.data).then(o.resolve);
        continue;
      }
      // what the other side misses, else on through the parcel
      let room = WINDOW;
      if (o.need) {
        for (const i of o.need.splice(0, room)) this.part(o, i), room--;
        if (!o.need.length) o.need = null;
      }
      while (room-- > 0 && o.next < o.head.n) this.part(o, o.next++);
      if (o.next >= o.head.n && !o.need && now - o.told > 400) {
        o.told = now;
        this.line.fast("p:head", o.head); // "do you have it all?"
      }
    }
    if (!this.out.size) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  part(/** @type {any} */ o, /** @type {number} */ i) {
    this.line.fast("p:part", { x: o.head.x, i, d: o.data.subarray(i * o.size, (i + 1) * o.size).toString("base64") });
  }

  /** a message of the line @returns {boolean} it was one of ours */
  got(/** @type {string} */ type, /** @type {any} */ b) {
    if (!String(type).startsWith("p:")) return false;
    if (!b || typeof b.x !== "string" || b.x.length > 24) return true;
    if (type === "p:head") this.head(b);
    else if (type === "p:part") this.piece(b);
    else if (type === "p:have") this.have(b);
    return true;
  }

  head(/** @type {any} */ h) {
    const done = this.in.get(h.x);
    if (done && done.done) return void this.answer(h.x, { done: true });
    if (!done) {
      const n = Number(h.n);
      const len = Number(h.len);
      const size = Number(h.size);
      if (!(n >= 1) || !(len >= 0) || len > MAX_BYTES || (size !== FAST && size !== SLOW) || n !== Math.max(1, Math.ceil(len / size))) return void this.answer(h.x, { no: true });
      for (const [k, v] of this.in) if (this.now() - v.at > 5 * QUIET_MS) this.in.delete(k);
      // a line carries one or two at a time; more than that is nobody's hub
      if ([...this.in.values()].filter((v) => !v.done).length >= OPEN || this.in.size >= 64) return void this.answer(h.x, { no: true });
      this.in.set(h.x, { h: { x: h.x, meta: h.meta, sum: h.sum, n, len, size, kind: String(h.kind || "").slice(0, 24) }, parts: new Array(n).fill(null), left: n, at: this.now(), early: [] });
      return;
    }
    this.missing(done);
  }

  missing(/** @type {any} */ p) {
    const need = [];
    for (let i = 0; i < p.parts.length && need.length < 90; i++) if (!p.parts[i]) need.push(i);
    if (need.length) this.answer(p.h.x, { need });
  }

  piece(/** @type {any} */ b) {
    const p = this.in.get(b.x);
    if (!p || p.done || typeof b.d !== "string") return;
    const i = Number(b.i);
    if (!(i >= 0 && i < p.parts.length) || p.parts[i]) return;
    const d = Buffer.from(b.d, "base64");
    if (d.length > p.h.size) return;
    p.parts[i] = d;
    p.at = this.now();
    p.left--;
    if (this.line.onProgress && p.h.n > 40 && p.left % 20 === 0) this.line.onProgress(p.h.kind, 1 - p.left / p.h.n);
    if (p.left) return;
    const all = Buffer.concat(p.parts);
    if (all.length !== p.h.len || sum(all) !== p.h.sum) {
      p.parts.fill(null);
      p.left = p.h.n;
      return void this.missing(p);
    }
    p.done = true;
    p.parts = [];
    this.answer(b.x, { done: true });
    this.line.onParcel(p.h.kind, all, p.h.meta);
  }

  have(/** @type {any} */ b) {
    const o = this.out.get(b.x);
    if (!o) return;
    o.at = this.now();
    if (b.done || b.no) {
      this.out.delete(b.x);
      return o.resolve(!!b.done);
    }
    if (Array.isArray(b.need)) o.need = b.need.map(Number).filter((/** @type {number} */ i) => i >= 0 && i < o.next);
  }

  answer(/** @type {string} */ x, /** @type {any} */ what) {
    this.line.fast("p:have", { x, ...what });
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    for (const o of this.out.values()) o.resolve(false);
    this.out.clear();
    this.in.clear();
  }
}

module.exports = { Parcels, FAST, SLOW, WINDOW };
