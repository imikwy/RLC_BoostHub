"use strict";

/** a Nostr relay on 127.0.0.1 for the co-op tests: keeps states, passes messages on, checks signatures */

const http = require("http");
const crypto = require("crypto");
const WS = require("../../core/plugins/coop/ws");
const R = require("../../core/plugins/coop/relays");

/** @param {{ date?: () => number }} [o] date: the time it names when somebody connects (none without it) */
function fakeRelay(o = {}) {
  const clients = new Set();
  const stored = new Map(); // pubkey:kind:d -> event
  const server = http.createServer();
  const match = (f, e) =>
    (!f.kinds || f.kinds.includes(e.kind)) &&
    (!f.authors || f.authors.includes(e.pubkey)) &&
    (!f.since || e.created_at >= f.since) &&
    (!f["#d"] || e.tags.some((t) => t[0] === "d" && f["#d"].includes(t[1])));
  server.on("upgrade", (req, sock) => {
    const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + WS.GUID).digest("base64");
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n${o.date ? `Date: ${new Date(o.date()).toUTCString()}\r\n` : ""}\r\n`);
    const c = { sock, subs: new Map(), buf: Buffer.alloc(0) };
    clients.add(c);
    const send = (arr) => sock.write(WS.encodeFrame(1, Buffer.from(JSON.stringify(arr)), null));
    sock.on("data", (chunk) => {
      c.buf = Buffer.concat([c.buf, chunk]);
      const out = WS.decodeFrames(c.buf);
      c.buf = Buffer.from(out.rest);
      for (const f of out.frames) {
        if (f.op === 8) return sock.end();
        if (f.op === 9) {
          sock.write(WS.encodeFrame(10, f.payload, null));
          continue;
        }
        if (f.op !== 1) continue;
        const m = JSON.parse(f.payload.toString());
        if (m[0] === "REQ") {
          c.subs.set(m[1], m.slice(2));
          for (const e of stored.values()) if (m.slice(2).some((flt) => match(flt, e))) send(["EVENT", m[1], e]);
          send(["EOSE", m[1]]);
        } else if (m[0] === "CLOSE") c.subs.delete(m[1]);
        else if (m[0] === "EVENT") {
          const e = m[1];
          if (!R.valid(e)) {
            send(["OK", e && e.id, false, "invalid: bad signature"]);
            continue;
          }
          send(["OK", e.id, true, ""]);
          if (e.kind >= 30000 && e.kind < 40000) {
            const d = (e.tags.find((t) => t[0] === "d") || [])[1] || "";
            const key = `${e.pubkey}:${e.kind}:${d}`;
            const old = stored.get(key);
            if (!old || old.created_at <= e.created_at) stored.set(key, e);
          }
          for (const o of clients) for (const [sid, fl] of o.subs) if (fl.some((flt) => match(flt, e))) o.sock.write(WS.encodeFrame(1, Buffer.from(JSON.stringify(["EVENT", sid, e])), null));
        }
      }
    });
    sock.on("close", () => clients.delete(c));
    sock.on("error", () => clients.delete(c));
  });
  return new Promise((res) =>
    server.listen(0, "127.0.0.1", () =>
      res({
        url: `ws://127.0.0.1:${server.address().port}`,
        stored,
        clients,
        dropAll: () => {
          for (const c of clients) c.sock.destroy();
        },
        close: () => new Promise((r) => {
          for (const c of clients) c.sock.destroy();
          server.close(() => r());
        }),
      })
    )
  );
}

module.exports = { fakeRelay };
