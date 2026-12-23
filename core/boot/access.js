// @ts-check
"use strict";

/**
 * Updates for people with an access code: they lie on GitHub like every release, but sealed.
 *
 * A sealed release has no boosthub-update.json and no packages anybody could open. It has
 *   boosthub-access.json   { format, version, salt, slots } , readable by everybody and worth nothing without a code
 *   access-manifest.bin    the update manifest, sealed
 *   access-NN.bin          the packages, sealed
 * One random key per release seals the files (AES-256-GCM). That key lies in the header once per code: sealed with a
 * key made from the code (scrypt, slow on purpose). So many codes open one release, no code stands in it, and a code
 * that is no longer wanted simply gets no slot in the next release. No server is needed.
 *
 * The codes themselves are never in the repository (scripts/access-codes.js keeps them in the owner's own folder).
 */

const crypto = require("crypto");

const FORMAT = 1;
const HEADER_NAME = "boosthub-access.json";
const MANIFEST_BIN = "access-manifest.bin";
/** scrypt: about 100 ms and 32 MB for one try */
const COST = { N: 1 << 15, r: 8, p: 1, maxmem: 80 * 1024 * 1024 };
/** without 0/O and 1/I/L: a code can be read out loud */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/** as it was typed or pasted: spaces, long dashes and small letters do not matter @param {any} code */
const clean = (code) =>
  String(code || "")
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .replace(/\s+/g, "")
    .toUpperCase();
/** @param {any} code */
const looksRight = (code) => /^BH-[A-Z0-9]+(-[A-Z0-9]+){2,}$/.test(clean(code)) && clean(code).length >= 16 && clean(code).length <= 64;
/** what may be shown of it: "BH-SUP-…-AUU8" @param {any} code */
const masked = (code) => {
  const p = clean(code).split("-");
  return p.length > 3 ? `${p[0]}-${p[1]}-…-${p[p.length - 1]}` : "…";
};
/** a new one: BH-<tag>-XXXX-XXXX-XXXX-XXXX, about 79 bits @param {string} [tag] */
function create(tag = "VIP") {
  const four = () => Array.from({ length: 4 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join("");
  return `BH-${clean(tag).replace(/[^A-Z0-9]/g, "").slice(0, 6) || "VIP"}-${four()}-${four()}-${four()}-${four()}`;
}

/** @param {string} code @param {Buffer} salt @returns {Promise<Buffer>} */
const keyOf = (code, salt) => new Promise((resolve, reject) => crypto.scrypt(clean(code), salt, 32, COST, (e, k) => (e ? reject(e) : resolve(k))));

/** [12 bytes iv][16 bytes tag][sealed] @param {Buffer} key @param {Buffer} data @param {string} name what it is: a file cannot stand in for another */
function seal(key, data, name) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(Buffer.from(name, "utf8"));
  const out = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), out]);
}
/** null: not this key, or damaged @param {Buffer} key @param {Buffer} buf @param {string} name @returns {Buffer | null} */
function unseal(key, buf, name) {
  if (!Buffer.isBuffer(buf) || buf.length < 28) return null;
  try {
    const d = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12), { authTagLength: 16 });
    d.setAAD(Buffer.from(name, "utf8"));
    d.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([d.update(buf.subarray(28)), d.final()]);
  } catch (e) {
    return null;
  }
}

/** The readable header of a sealed release. @param {string} version @param {Buffer} key @param {string[]} codes */
async function header(version, key, codes) {
  const salt = crypto.randomBytes(16);
  const slots = [];
  for (const code of new Set(codes.map(clean))) slots.push(seal(await keyOf(code, salt), key, `slot:${version}`).toString("base64"));
  // in no order that says whose is whose
  slots.sort();
  return { format: FORMAT, version, salt: salt.toString("base64"), slots };
}

/** The release's key, when the code opens it; else null. @param {any} head @param {any} code @returns {Promise<Buffer | null>} */
async function open(head, code) {
  if (!head || head.format !== FORMAT || typeof head.version !== "string" || !Array.isArray(head.slots) || !looksRight(code)) return null;
  const mine = await keyOf(code, Buffer.from(String(head.salt || ""), "base64"));
  for (const s of head.slots.slice(0, 5000)) {
    const key = unseal(mine, Buffer.from(String(s), "base64"), `slot:${head.version}`);
    if (key && key.length === 32) return key;
  }
  return null;
}

module.exports = { FORMAT, HEADER_NAME, MANIFEST_BIN, clean, looksRight, masked, create, seal, unseal, header, open };
