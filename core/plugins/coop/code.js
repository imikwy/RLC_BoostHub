// @ts-check
"use strict";

/**
 * The co-op code: the one thing a host sends a friend, once. It holds only a random 16-byte secret (plus a version
 * and a check byte against typos); everything else (where the host is, who it is) the two hubs learn from each other,
 * encrypted with keys derived from that secret.
 *
 * Version 2 is the code of a whole career (door.js): everybody who gets it can use it.
 *
 *   bytes: version (1) | secret (16) | check (1) = sha256(version | secret)[0]
 *   text:  "BH-" + base32 (RFC 4648, no padding), in groups of four: BH-ABCD-EFGH-…  (29 characters of base32)
 *
 * Typing is forgiving: case, spaces, dashes and the look-alikes 0/O, 1/I, 8/B are accepted.
 */

const nodeCrypto = require("crypto");
const C = require("./crypto");

const VERSION = 1;
const DOOR = 2;
const PREFIX = "BH-";
const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHA[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHA[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of text) {
    const i = ALPHA.indexOf(ch);
    if (i < 0) return null;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

const check = (body) => C.sha256(body)[0];

/** a new code: { code, secret }; door: for everybody of a career, else for one pairing @param {boolean} [door] */
function create(door = false) {
  const secret = nodeCrypto.randomBytes(16);
  return { code: encode(secret, door ? DOOR : VERSION), secret };
}

function encode(secret, version = VERSION) {
  const body = Buffer.concat([Buffer.from([version]), Buffer.from(secret)]);
  const text = base32(Buffer.concat([body, Buffer.from([check(body)])]));
  return PREFIX + text.match(/.{1,4}/g).join("-");
}

/** the secret in a code someone typed or pasted, or { error } */
function decode(input) {
  let s = String(input || "").toUpperCase().replace(/[\s-]+/g, "");
  // the prefix, however it was typed ("BH-", "bh ", "BH"): the code itself always starts with "A" (version 1)
  if (s.startsWith("BH")) s = s.slice(2);
  // 0, 1 and 8 are not in the alphabet: read them as the letters they look like
  s = s.replace(/0/g, "O").replace(/1/g, "I").replace(/8/g, "B");
  if (!s) return { error: "empty" };
  const b = unbase32(s);
  if (!b) return { error: "chars" };
  if (b.length !== 18) return { error: "length" };
  if (b[0] !== VERSION && b[0] !== DOOR) return { error: "version" };
  if (check(b.subarray(0, 17)) !== b[17]) return { error: "typo" };
  return b[0] === DOOR ? { secret: b.subarray(1, 17), door: true } : { secret: b.subarray(1, 17) };
}

/**
 * What both sides derive from a pairing's secret:
 *   topic   the "d" tag both post under on the relays (who posts it is told by their own key)
 *   relay   the key that seals what goes over the relays
 *   link    the key that seals the direct link (UDP), game packets excepted
 *   id      a short id for logs and storage (not secret)
 */
function derive(secret) {
  return {
    topic: C.hex(C.deriveKey(secret, "topic")).slice(0, 32),
    relay: C.deriveKey(secret, "relay"),
    link: C.deriveKey(secret, "link"),
    id: C.hex(C.deriveKey(secret, "id")).slice(0, 12),
  };
}

module.exports = { create, encode, decode, derive, base32, unbase32, PREFIX };
