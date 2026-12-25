// @ts-check
"use strict";

/**
 * The co-op link in a thread of its own (worker_threads).
 *
 * Every game packet of a co-op match passes the link twice a frame, 120 times a second each way. In the hub's main
 * process it waited for whatever else that process did: saving the career (megabytes of JSON, written at once),
 * reading the plugin's status files, the window's calls. Each such moment held every packet back, and the friend's
 * game stuttered while the host (whose game is the server) played at 0 ping (champ, 18 Dec 2026: "i have 0 ping and
 * my friend lags hella"). Here the socket, the hole punching and the game tunnel live in a worker: nothing the main
 * process does touches the packets any more.
 *
 * LinkThread has the Link's methods and events (link.js); the calls go to the worker as messages, the answers and
 * events come back. What the plugin asks at once (linked, port, sock) it gets from a copy the worker keeps current.
 * If the worker cannot start, the plugin falls back to the Link in its own thread (main.js).
 */

const path = require("path");
const { fits } = require("./link");
const { EventEmitter } = require("events");

const STATE_MS = 400;

// ------------------------------------------------------------------ the worker's side

function workerMain() {
  const { parentPort, workerData } = require("worker_threads");
  const { Link } = require("./link");
  const log = {
    info: (...a) => parentPort.postMessage({ t: "log", level: "info", msg: a.map(String).join(" ") }),
    warn: (...a) => parentPort.postMessage({ t: "log", level: "warn", msg: a.map(String).join(" ") }),
    debug() {},
  };
  const { __boosthubLink, ...opts } = workerData || {};
  const link = new Link({ ...opts, log });
  for (const ev of ["up", "down", "message"]) link.on(ev, (...args) => parentPort.postMessage({ t: "event", ev, args }));
  // what the main thread asks synchronously: which pairings are linked, the port
  const state = () => {
    const linked = {};
    for (const id of link.peers.keys()) linked[id] = link.linked(id);
    parentPort.postMessage({ t: "state", port: link.port, sock: !!link.sock, linked });
  };
  const timer = setInterval(state, STATE_MS);
  parentPort.on("message", async (m) => {
    if (!m || m.t !== "call") return;
    let out;
    let error = null;
    try {
      if (m.fn === "start" || m.fn === "addresses" || m.fn === "openJoin") out = await link[m.fn](...(m.args || []));
      else if (m.fn === "connect") {
        // the key crossed as a Uint8Array: the link's crypto takes a Buffer
        const [id, key, role, addrs] = m.args || [];
        out = link.connect(id, Buffer.from(key), role, addrs);
      } else if (["stop", "forget", "sendMsg", "linked", "openHost", "setClock"].includes(m.fn)) out = link[m.fn](...(m.args || []));
      else error = `no such call: ${m.fn}`;
      if (m.fn === "connect") out = !!out; // the peer object stays here
    } catch (e) {
      error = (e && e.message) || String(e);
    }
    state();
    parentPort.postMessage({ t: "result", id: m.id, out, error });
    if (m.fn === "stop") {
      clearInterval(timer);
      setTimeout(() => process.exit(0), 50);
    }
  });
}

// ------------------------------------------------------------------ the main thread's side

class LinkThread extends EventEmitter {
  /** @param {{ port?: number, gamePort?: number, log?: any, stunServers?: string[] }} [o] */
  constructor(o = {}) {
    super();
    const { Worker } = require("worker_threads");
    this.log = o.log || { info() {}, warn() {}, debug() {} };
    this.port = o.port == null ? 7790 : o.port;
    this.sock = null;
    this.linkedNow = {};
    this.calls = new Map();
    this.seq = 0;
    const data = { __boosthubLink: true, port: o.port, gamePort: o.gamePort, stunServers: o.stunServers };
    // no execArgv of ours (under node --test it would make the worker a test runner)
    this.worker = new Worker(__filename, { workerData: data, execArgv: [] });
    this.worker.on("message", (m) => this.onMessage(m));
    this.worker.on("error", (e) => {
      this.log.warn("link thread: " + ((e && e.message) || e));
      for (const c of this.calls.values()) c.reject(e);
      this.calls.clear();
    });
    this.worker.unref();
  }

  onMessage(m) {
    if (!m) return;
    if (m.t === "log") this.log[m.level === "warn" ? "warn" : "info"](m.msg);
    else if (m.t === "event") this.emit(m.ev, ...(m.args || []));
    else if (m.t === "state") {
      this.port = m.port;
      this.sock = m.sock ? true : null;
      this.linkedNow = m.linked || {};
    } else if (m.t === "result") {
      const c = this.calls.get(m.id);
      if (!c) return;
      this.calls.delete(m.id);
      if (m.error) c.reject(new Error(m.error));
      else c.resolve(m.out);
    }
  }

  call(fn, ...args) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.calls.set(id, { resolve, reject });
      this.worker.postMessage({ t: "call", id, fn, args });
    });
  }

  start() {
    return this.call("start").then((port) => {
      this.port = port;
      this.sock = true;
      return port;
    });
  }
  stop() {
    this.call("stop").catch(() => {});
    this.sock = null;
  }
  addresses(o) {
    return this.call("addresses", o);
  }
  connect(id, key, role, addrs) {
    // a Buffer crosses to the worker as a Uint8Array: the worker's Link takes either
    this.call("connect", id, key, role, addrs).catch((e) => this.log.warn("link connect: " + e.message));
    return true;
  }
  setClock(off) {
    this.call("setClock", off).catch(() => {});
  }
  forget(id) {
    this.call("forget", id).catch(() => {});
    delete this.linkedNow[id];
  }
  /** sent when linked (the worker checks it again); false when not linked now, or too big for one packet: the caller
   *  uses the relays then (the worker only said so to itself, and the message was lost without a word) */
  sendMsg(id, type, body) {
    if (!this.linked(id) || !fits(type, body)) return false;
    this.call("sendMsg", id, type, body).catch(() => {});
    return true;
  }
  linked(id) {
    return !!this.linkedNow[id];
  }
  openHost(id) {
    this.call("openHost", id).catch(() => {});
    return true;
  }
  openJoin(id) {
    return this.call("openJoin", id).catch(() => false);
  }
}

// loaded as our worker (new Worker(__filename) with our mark): run the link here
{
  const wt = require("worker_threads");
  if (!wt.isMainThread && wt.workerData && wt.workerData.__boosthubLink === true) workerMain();
}

module.exports = { LinkThread, workerMain };
