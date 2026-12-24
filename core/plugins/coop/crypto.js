// @ts-check
"use strict";

/**
 * Co-op crypto, Node only (no packages):
 *  - BIP-340 Schnorr signatures on secp256k1: what Nostr relays check on every event (Node 20 has secp256k1 ECDH,
 *    but no Schnorr signatures, so the curve math is here, with BigInt; tested with BIP-340's own test vectors)
 *  - AES-256-GCM sealing with keys derived (HKDF-SHA256) from a pairing's secret: what the relays carry and what the
 *    direct link sends is ciphertext only
 */

const nodeCrypto = require("crypto");

// ------------------------------------------------------------------ secp256k1

const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = {
  x: 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  y: 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
};

const mod = (a, m = P) => {
  const r = a % m;
  return r >= 0n ? r : r + m;
};
/** a^-1 mod m (extended Euclid) */
function inv(a, m = P) {
  let [r0, r1] = [mod(a, m), m];
  let [s0, s1] = [1n, 0n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  if (r0 !== 1n) throw new Error("not invertible");
  return mod(s0, m);
}
function powMod(b, e, m = P) {
  let r = 1n;
  b = mod(b, m);
  while (e > 0n) {
    if (e & 1n) r = (r * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return r;
}

// points in Jacobian coordinates (X, Y, Z); null is the point at infinity
function jac(p) {
  return p ? { X: p.x, Y: p.y, Z: 1n } : null;
}
function aff(J) {
  if (!J || J.Z === 0n) return null;
  const zi = inv(J.Z);
  const zi2 = (zi * zi) % P;
  return { x: mod(J.X * zi2), y: mod(J.Y * zi2 * zi) };
}
function dbl(J) {
  if (!J || J.Y === 0n) return null;
  const { X, Y, Z } = J;
  const YY = (Y * Y) % P;
  const S = mod(4n * X * YY);
  const M = mod(3n * X * X);
  const X3 = mod(M * M - 2n * S);
  const Y3 = mod(M * (S - X3) - 8n * YY * YY);
  const Z3 = mod(2n * Y * Z);
  return { X: X3, Y: Y3, Z: Z3 };
}
function add(A, B) {
  if (!A) return B;
  if (!B) return A;
  const Z1Z1 = (A.Z * A.Z) % P;
  const Z2Z2 = (B.Z * B.Z) % P;
  const U1 = (A.X * Z2Z2) % P;
  const U2 = (B.X * Z1Z1) % P;
  const S1 = (A.Y * B.Z * Z2Z2) % P;
  const S2 = (B.Y * A.Z * Z1Z1) % P;
  if (U1 === U2) return S1 === S2 ? dbl(A) : null;
  const H = mod(U2 - U1);
  const R = mod(S2 - S1);
  const HH = (H * H) % P;
  const HHH = (H * HH) % P;
  const V = (U1 * HH) % P;
  const X3 = mod(R * R - HHH - 2n * V);
  const Y3 = mod(R * (V - X3) - S1 * HHH);
  const Z3 = (A.Z * B.Z * H) % P;
  return { X: X3, Y: Y3, Z: Z3 };
}
/** k·pt (affine in, affine out) */
function mul(pt, k) {
  let R = null;
  let Q = jac(pt);
  k = mod(k, N);
  while (k > 0n) {
    if (k & 1n) R = add(R, Q);
    Q = dbl(Q);
    k >>= 1n;
  }
  return aff(R);
}
function liftX(x) {
  if (x >= P) return null;
  const c = mod(x * x * x + 7n);
  const y = powMod(c, (P + 1n) / 4n);
  if ((y * y) % P !== c) return null;
  return { x, y: y % 2n === 0n ? y : P - y };
}

// ------------------------------------------------------------------ bytes

const toBig = (buf) => BigInt("0x" + (Buffer.from(buf).toString("hex") || "0"));
const toBuf32 = (n) => Buffer.from(n.toString(16).padStart(64, "0"), "hex");
const sha256 = (...parts) => nodeCrypto.createHash("sha256").update(Buffer.concat(parts.map((p) => Buffer.from(p)))).digest();
const TAGS = {};
function taggedHash(tag, ...parts) {
  const t = TAGS[tag] || (TAGS[tag] = sha256(Buffer.from(tag, "utf8")));
  return sha256(t, t, ...parts);
}
const hex = (b) => Buffer.from(b).toString("hex");
const fromHex = (s) => {
  if (typeof s !== "string" || !/^[0-9a-f]*$/i.test(s) || s.length % 2) throw new Error("bad hex");
  return Buffer.from(s, "hex");
};

// ------------------------------------------------------------------ BIP-340

/** the x-only public key (32 bytes) of a 32-byte secret key */
function publicKey(secret) {
  const d = toBig(secret);
  if (d <= 0n || d >= N) throw new Error("bad secret key");
  return toBuf32(mul(G, d).x);
}

/** a Schnorr signature (64 bytes) of a 32-byte message; aux: 32 random bytes (fresh by default) */
function sign(msg, secret, aux = nodeCrypto.randomBytes(32)) {
  const m = Buffer.from(msg);
  if (m.length !== 32) throw new Error("message must be 32 bytes");
  const d0 = toBig(secret);
  if (d0 <= 0n || d0 >= N) throw new Error("bad secret key");
  const Pt = mul(G, d0);
  const d = Pt.y % 2n === 0n ? d0 : N - d0;
  const t = toBuf32(d ^ toBig(taggedHash("BIP0340/aux", aux)));
  const px = toBuf32(Pt.x);
  const k0 = mod(toBig(taggedHash("BIP0340/nonce", t, px, m)), N);
  if (k0 === 0n) throw new Error("bad nonce");
  const R = mul(G, k0);
  const k = R.y % 2n === 0n ? k0 : N - k0;
  const rx = toBuf32(R.x);
  const e = mod(toBig(taggedHash("BIP0340/challenge", rx, px, m)), N);
  return Buffer.concat([rx, toBuf32(mod(k + e * d, N))]);
}

/** true when sig is a valid signature of msg by the x-only public key pub */
function verify(msg, pub, sig) {
  try {
    const m = Buffer.from(msg);
    const s64 = Buffer.from(sig);
    if (m.length !== 32 || s64.length !== 64 || Buffer.from(pub).length !== 32) return false;
    const Pt = liftX(toBig(pub));
    if (!Pt) return false;
    const r = toBig(s64.subarray(0, 32));
    const s = toBig(s64.subarray(32));
    if (r >= P || s >= N) return false;
    const e = mod(toBig(taggedHash("BIP0340/challenge", s64.subarray(0, 32), pub, m)), N);
    const R = aff(add(jac(mul(G, s)), jac(mul({ x: Pt.x, y: mod(-Pt.y) }, e))));
    return !!R && R.y % 2n === 0n && R.x === r;
  } catch (e) {
    return false;
  }
}

/** a new random secret key (32 bytes, valid for secp256k1) */
function newSecret() {
  for (;;) {
    const b = nodeCrypto.randomBytes(32);
    const d = toBig(b);
    if (d > 0n && d < N) return b;
  }
}

// ------------------------------------------------------------------ sealing (AES-256-GCM)

/** a 32-byte key for one purpose, from a pairing's secret (HKDF-SHA256) */
function deriveKey(secret, purpose) {
  return Buffer.from(nodeCrypto.hkdfSync("sha256", Buffer.from(secret), Buffer.from("boosthub-coop-v1"), Buffer.from(String(purpose)), 32));
}

/** seal bytes or a string: nonce(12) | tag(16) | ciphertext; `ad` binds extra data that is not secret */
function seal(key, plain, ad) {
  const iv = nodeCrypto.randomBytes(12);
  const c = nodeCrypto.createCipheriv("aes-256-gcm", key, iv);
  if (ad) c.setAAD(Buffer.from(ad));
  const body = Buffer.concat([c.update(Buffer.from(plain)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

/** open what seal() made; null when it was changed, is too short, or the key or ad differ */
function open(key, sealed, ad) {
  try {
    const b = Buffer.from(sealed);
    if (b.length < 28) return null;
    const d = nodeCrypto.createDecipheriv("aes-256-gcm", key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    if (ad) d.setAAD(Buffer.from(ad));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]);
  } catch (e) {
    return null;
  }
}

/**
 * What two keys have in common (ECDH): the x of secret * the other one's point. Both sides get the same, whichever of
 * the two points with this x is meant. Our own curve: Electron's crypto has no secp256k1.
 * @param {Buffer} secret @param {string} pub hex, x only @returns {Buffer}
 */
function shared(secret, pub) {
  const p = liftX(toBig(fromHex(pub)));
  if (!p) throw new Error("not a public key");
  return toBuf32(mul(p, toBig(secret)).x);
}

module.exports = { shared, publicKey, sign, verify, newSecret, deriveKey, seal, open, sha256, taggedHash, hex, fromHex };
