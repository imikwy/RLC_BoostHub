// @ts-check
"use strict";

/**
 * A small WebSocket client (RFC 6455) for the relays: Node 20 (the hub's Electron 33) has none built in.
 * Text messages only (what Nostr uses), client frames masked, ping answered with pong, fragments joined,
 * close handled both ways. ws:// (tests, a local relay) and wss:// (TLS).
 *
 *   const s = connect("wss://relay.example", { timeoutMs: 8000 });
 *   s.on("open", () => s.send("[...]")); s.on("message", (text) => ...); s.on("close", (why) => ...);
 */

const net = require("net");
const tls = require("tls");
const crypto = require("crypto");
const { EventEmitter } = require("events");

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 4 * 1024 * 1024;

/** one frame: { fin, op, payload } -> bytes (mask: 4 bytes for a client, null for a server) */
function encodeFrame(op, payload, mask) {
  const data = Buffer.from(payload || "");
  const len = data.length;
  const head = [0x80 | op];
  const m = mask ? 0x80 : 0;
  if (len < 126) head.push(m | len);
  else if (len < 65536) head.push(m | 126, len >> 8, len & 255);
  else {
    head.push(m | 127, 0, 0, 0, 0);
    head.push((len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255);
  }
  if (!mask) return Buffer.concat([Buffer.from(head), data]);
  const body = Buffer.alloc(len);
  for (let i = 0; i < len; i++) body[i] = data[i] ^ mask[i & 3];
  return Buffer.concat([Buffer.from(head), Buffer.from(mask), body]);
}

/** frames out of a buffer: { frames: [{ fin, op, payload }], rest } (rest: an unfinished frame) */
function decodeFrames(buf) {
  const frames = [];
  let off = 0;
  for (;;) {
    if (buf.length - off < 2) break;
    const b0 = buf[off];
    const b1 = buf[off + 1];
    let len = b1 & 127;
    let p = off + 2;
    if (len === 126) {
      if (buf.length - p < 2) break;
      len = buf.readUInt16BE(p);
      p += 2;
    } else if (len === 127) {
      if (buf.length - p < 8) break;
      const hi = buf.readUInt32BE(p);
      len = hi * 2 ** 32 + buf.readUInt32BE(p + 4);
      p += 8;
    }
    const masked = (b1 & 0x80) !== 0;
    const mask = masked ? buf.subarray(p, p + 4) : null;
    if (masked) p += 4;
    if (len > MAX_MESSAGE) throw new Error("frame too large");
    if (buf.length - p < len) break;
    let payload = buf.subarray(p, p + len);
    if (mask) {
      const out = Buffer.alloc(len);
      for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3];
      payload = out;
    }
    frames.push({ fin: (b0 & 0x80) !== 0, op: b0 & 15, payload: Buffer.from(payload) });
    off = p + len;
  }
  return { frames, rest: buf.subarray(off) };
}

class Socket extends EventEmitter {
  constructor() {
    super();
    /** @type {"connecting"|"open"|"closing"|"closed"} */
    this.state = "connecting";
    this.sock = null;
    this.buf = Buffer.alloc(0);
    this.parts = [];
    this.timer = null;
    this.date = 0;
  }
  send(text) {
    if (this.state !== "open") return false;
    this.sock.write(encodeFrame(1, Buffer.from(String(text), "utf8"), crypto.randomBytes(4)));
    return true;
  }
  ping() {
    if (this.state === "open") this.sock.write(encodeFrame(9, Buffer.alloc(0), crypto.randomBytes(4)));
  }
  close(code = 1000) {
    if (this.state === "closed") return;
    if (this.state === "open") {
      this.state = "closing";
      const b = Buffer.alloc(2);
      b.writeUInt16BE(code);
      try {
        this.sock.write(encodeFrame(8, b, crypto.randomBytes(4)));
      } catch (e) {
        /* the socket is already gone */
      }
      setTimeout(() => this.end("closed by us"), 1000).unref();
    } else this.end("closed by us");
  }
  end(why) {
    if (this.state === "closed") return;
    this.state = "closed";
    clearTimeout(this.timer);
    try {
      this.sock && this.sock.destroy();
    } catch (e) {
      /* gone */
    }
    this.emit("close", why);
  }
}

/**
 * Open a WebSocket. Emits "open", "message" (text), "close" (why). Never throws: problems end in "close".
 * @param {string} url ws:// or wss://
 * @param {{ timeoutMs?: number }} [opts]
 */
function connect(url, opts = {}) {
  const s = new Socket();
  let u;
  try {
    u = new URL(url);
    if (u.protocol !== "ws:" && u.protocol !== "wss:") throw new Error("not a ws url");
  } catch (e) {
    setImmediate(() => s.end("bad url"));
    return s;
  }
  const secure = u.protocol === "wss:";
  const port = Number(u.port) || (secure ? 443 : 80);
  const key = crypto.randomBytes(16).toString("base64");
  const expect = crypto.createHash("sha1").update(key + GUID).digest("base64");
  s.timer = setTimeout(() => s.end("timeout"), opts.timeoutMs || 8000);
  s.timer.unref && s.timer.unref();
  const sock = secure ? tls.connect({ host: u.hostname, port, servername: u.hostname }) : net.connect({ host: u.hostname, port });
  s.sock = sock;
  sock.setNoDelay(true);
  sock.on("error", (e) => s.end("error: " + (e && e.code ? e.code : e && e.message)));
  sock.on("close", () => s.end("socket closed"));
  sock.once(secure ? "secureConnect" : "connect", () => {
    const path = (u.pathname || "/") + (u.search || "");
    sock.write(
      `GET ${path} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
        `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\nUser-Agent: BoostHub\r\n\r\n`
    );
  });
  let head = Buffer.alloc(0);
  const onData = (chunk) => {
    if (s.state === "connecting") {
      head = Buffer.concat([head, chunk]);
      const end = head.indexOf("\r\n\r\n");
      if (end < 0) {
        if (head.length > 16384) s.end("bad handshake");
        return;
      }
      const text = head.subarray(0, end).toString("latin1");
      const ok = /^HTTP\/1\.1 101/.test(text) && new RegExp(`^sec-websocket-accept:\\s*${expect.replace(/[+/=]/g, "\\$&")}\\s*$`, "im").test(text);
      if (!ok) return s.end("handshake refused: " + text.split("\r\n")[0]);
      clearTimeout(s.timer);
      s.state = "open";
      // the server's clock in its answer (0: it did not say): relays.js corrects ours by it
      s.date = Date.parse((/^date:\s*(.+?)\s*$/im.exec(text) || [])[1] || "") || 0;
      s.emit("open");
      chunk = head.subarray(end + 4);
      head = Buffer.alloc(0);
      if (!chunk.length) return;
    }
    s.buf = Buffer.concat([s.buf, chunk]);
    let out;
    try {
      out = decodeFrames(s.buf);
    } catch (e) {
      return s.end("bad frame");
    }
    s.buf = Buffer.from(out.rest);
    for (const f of out.frames) {
      if (f.op === 9) sock.write(encodeFrame(10, f.payload, crypto.randomBytes(4)));
      else if (f.op === 10) s.emit("pong");
      else if (f.op === 8) {
        if (s.state === "open") {
          try {
            sock.write(encodeFrame(8, f.payload.subarray(0, 2), crypto.randomBytes(4)));
          } catch (e) {
            /* gone */
          }
        }
        return s.end("closed by the relay");
      } else if (f.op === 1 || f.op === 2 || f.op === 0) {
        s.parts.push(f.payload);
        if (f.fin) {
          const msg = Buffer.concat(s.parts);
          s.parts = [];
          if (msg.length > MAX_MESSAGE) return s.end("message too large");
          s.emit("message", msg.toString("utf8"));
        }
      }
    }
  };
  sock.on("data", onData);
  return s;
}

module.exports = { connect, encodeFrame, decodeFrames, GUID };
