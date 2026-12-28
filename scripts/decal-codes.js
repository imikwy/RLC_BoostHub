#!/usr/bin/env node
// @ts-check
"use strict";

/**
 * Special decals and the codes that give one away (docs/DECAL-CODES.md). Everything secret lies next to the access codes
 * (scripts/access-codes.js), in <home>/Documents/BoostHub-Codes/decals, never in the repository:
 *   owner.json    our signing key and the word the server knows us by      codes.json   every code we made, and for whom
 *   decals.json   the packed decals with their keys                        <id>.bhg     the packages
 *
 *   node scripts/decal-codes.js setup                      once: makes the keys, writes the public one into the app
 *   node scripts/decal-codes.js server <address>           the server's address, for the app and for this script
 *   node scripts/decal-codes.js pack <folder>              a design's folder (decal-designs.js) becomes a package
 *   node scripts/decal-codes.js pack <folder of folders>   every design in it, one package each
 *   node scripts/decal-codes.js pack <picture.png> --name <name> --body <car's number>     a still decal, 2048 x 2048
 *   node scripts/decal-codes.js upload <decal>             the package goes to the server
 *   node scripts/decal-codes.js make <decal> <how many> [label] [--until 2027-01-31]
 *   node scripts/decal-codes.js list [label or decal]      the codes: free, used, off
 *   node scripts/decal-codes.js off <code> | on <code>
 *   node scripts/decal-codes.js replace <code>             a new code for somebody who lost theirs; the old one goes off
 *   node scripts/decal-codes.js ping                       is it awake? (a free server sleeps after a week without use)
 *
 * <decal>: its name, or the first letters of its id. For upload and make also "all": every packed decal (upload: those that
 * are not on the server yet; make: so many codes for each).
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const access = require("./access-codes");
const codes = require("../core/plugins/car-presets/gift-codes");
const packages = require("../core/plugins/car-presets/gift-package");
const designs = require("../core/plugins/car-presets/decal-designs");
const png = require("../core/plugins/car-presets/png");
const { SIDE, hashOf } = require("../core/plugins/car-presets/wraps");

const APP = path.join(__dirname, "../core/plugins/car-presets/gifts.json");

/** home: the folder for what is secret; app: the file that ships with the app @param {{ home?: string, app?: string, say?: (t: string) => void }} [o] */
function tool({ home = path.join(path.dirname(access.FILE), "decals"), app = APP, say = console.log } = {}) {
  const at = (/** @type {string} */ n) => path.join(home, n);
  const load = (/** @type {string} */ n, /** @type {any} */ none) => (fs.existsSync(at(n)) ? JSON.parse(fs.readFileSync(at(n), "utf8")) : none);
  const save = (/** @type {string} */ n, /** @type {any} */ v) => {
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(at(n) + ".tmp", JSON.stringify(v, null, 2));
    fs.renameSync(at(n) + ".tmp", at(n));
  };
  const owner = () => {
    const o = load("owner.json", null);
    if (!o) throw new Error("no keys yet: node scripts/decal-codes.js setup");
    return o;
  };
  const shipped = () => JSON.parse(fs.readFileSync(app, "utf8"));
  const ship = (/** @type {any} */ v) => fs.writeFileSync(app, JSON.stringify(v, null, 2) + "\n");
  const find = (/** @type {any} */ what) => {
    const w = String(what || "").toLowerCase();
    const hit = load("decals.json", []).filter((/** @type {any} */ d) => w && (d.name.toLowerCase() === w || d.id.startsWith(w)));
    if (hit.length !== 1) throw new Error(hit.length ? `"${what}" is more than one decal` : `no packed decal "${what}"`);
    return hit[0];
  };
  const findCode = (/** @type {any} */ v) => {
    const r = codes.readText(v);
    if (r.kind !== "code") throw new Error("that is no decal code (BHD-...), or there is a mistake in it");
    return r.text;
  };

  /** a question to the server, as its owner */
  async function ask(/** @type {any} */ body) {
    const o = owner();
    if (!o.server) throw new Error("no server yet: node scripts/decal-codes.js server <address>");
    let r;
    try {
      r = await fetch(o.server, { method: "POST", redirect: "error", headers: { "content-type": "application/json", "x-boosthub-admin": o.word }, body: JSON.stringify({ v: 1, ...body }), signal: AbortSignal.timeout(30000) });
    } catch (e) {
      throw new Error("the server does not answer. Asleep? docs/DECAL-CODES.md says how to wake it up");
    }
    const j = await r.json().catch(() => null);
    if (!j || j.v !== 1) throw new Error(`the server does not answer as ours does (HTTP ${r.status}). Asleep? docs/DECAL-CODES.md says how to wake it up`);
    if (!j.ok) throw new Error(({ admin: "the server does not know this word: is GIFTS_ADMIN set to what setup says?", gift: "the server does not have this decal: upload it first" })[/** @type {"admin"} */ (j.why)] || `the server says: ${j.why}`);
    return j;
  }

  /** the picture small, for lists: every eighth point's square, mixed */
  function small(/** @type {Buffer} */ picture) {
    const px = png.pixels(picture, SIDE); // blue first
    const k = 8;
    const n = SIDE / k;
    const out = new Uint8Array(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const sum = [0, 0, 0, 0];
        for (let j = 0; j < k; j += 2) for (let i = 0; i < k; i += 2) for (let c = 0; c < 4; c++) sum[c] += px[((y * k + j) * SIDE + x * k + i) * 4 + c];
        for (let c = 0; c < 4; c++) out[(y * n + x) * 4 + [2, 1, 0, 3][c]] = Math.round(sum[c] / 16);
      }
    return png.encode(n, n, out);
  }
  /** the copy a friend's PC gets, as the app makes them; ffmpeg does it. null: there is no ffmpeg */
  function webp(/** @type {string} */ file) {
    const r = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-c:v", "libwebp", "-quality", "86", "-f", "webp", "-"], { maxBuffer: 32 * 1024 * 1024, windowsHide: true });
    return r.status === 0 && r.stdout.length > 100 ? r.stdout : null;
  }

  const does = {
    setup() {
      const had = load("owner.json", null);
      const o = had || { sign: crypto.generateKeyPairSync("ed25519").privateKey.export({ format: "pem", type: "pkcs8" }), word: crypto.randomBytes(32).toString("base64url"), server: "" };
      if (!had) save("owner.json", o);
      const pub = crypto.createPublicKey(o.sign).export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
      const s = shipped();
      if (!s.keys.includes(pub)) ship({ ...s, keys: [...s.keys, pub] });
      say(`${had ? "the keys were there already" : "the keys are made"}: ${at("owner.json")}\nKeep a copy of that folder somewhere safe: without it nobody can make a decal the app opens.`);
      say(`\nthe server's secret GIFTS_ADMIN:\n${crypto.createHash("sha256").update(o.word).digest("hex")}`);
    },
    server(/** @type {string} */ url) {
      if (!/^https:\/\/\S+$|^http:\/\/127\.0\.0\.1[:/]/.test(url || "")) throw new Error("an address with https://");
      save("owner.json", { ...owner(), server: url });
      ship({ ...shipped(), server: url });
      say(`from the next release on the app asks ${url}`);
    },
    pack(/** @type {string} */ from, /** @type {any} */ _, /** @type {any} */ __, /** @type {any} */ opt) {
      const o = owner();
      // a folder of designs: all are looked at before the first is packed, so a broken one does not leave half of them
      if (fs.statSync(from).isDirectory() && !fs.existsSync(path.join(from, "design.json"))) {
        const all = fs.readdirSync(from).filter((n) => designs.ID.test(n)).sort().map((n) => path.join(path.resolve(from), n));
        if (!all.length) throw new Error("no design in this folder");
        for (const d of all) designs.read(d);
        for (const d of all) does.pack(d, _, __, {});
        return;
      }
      const list = load("decals.json", []);
      /** @type {Record<string, Buffer>} */ let files = {};
      let what;
      let picture;
      if (fs.statSync(from).isDirectory()) {
        const d = designs.read(path.resolve(from));
        for (const f of ["design.json", "shader.txt", "still.png", ...d.maps.map((/** @type {any} */ m) => m.file)]) files[f] = d.from.read(f);
        for (const f of ["share.webp", "thumb.png"]) if (d.from.has(f)) files[f] = d.from.read(f);
        picture = path.join(from, "still.png");
        what = { id: d.id, kind: "design", name: d.name, body: d.body, hash: d.hash() };
      } else {
        const name = String(opt.name || "").trim().slice(0, 32);
        const body = Number(opt.body);
        if (!name || !(Number.isInteger(body) && body > 0)) throw new Error("a still decal needs --name and --body");
        files = { "picture.png": fs.readFileSync(from) };
        picture = from;
        const old = list.find((/** @type {any} */ x) => x.kind === "still" && x.name === name && x.body === body);
        what = { id: old ? old.id : crypto.randomBytes(8).toString("hex"), kind: "still", name, body, hash: hashOf(files["picture.png"]) };
      }
      const whole = files["picture.png"] || files["still.png"];
      png.check(whole, SIDE);
      if (!files["thumb.png"]) files["thumb.png"] = small(whole);
      if (!files["share.webp"]) {
        const w = webp(picture);
        if (w) files["share.webp"] = w;
        else say("no ffmpeg here: friends in a match together will not see this decal. Put a share.webp into the folder.");
      }
      const key = crypto.randomBytes(32);
      const data = packages.build({ ...what, made: new Date().toISOString().slice(0, 10) }, files, key, crypto.createPrivateKey(o.sign));
      fs.writeFileSync(at(what.id + ".bhg"), data);
      const sha256 = packages.sha256(data);
      save("decals.json", [...list.filter((/** @type {any} */ x) => x.id !== what.id), { id: what.id, name: what.name, kind: what.kind, body: what.body, key: key.toString("base64"), size: data.length, sha256, file: `${what.id}-${sha256.slice(0, 12)}.bhg`, up: false }]);
      say(`packed: ${what.name} (${what.id}), ${(data.length / 1048576).toFixed(1)} MB. Next: upload`);
    },
    async upload(/** @type {string} */ which) {
      if (which === "all") {
        const rest = load("decals.json", []).filter((/** @type {any} */ x) => !x.up);
        for (const x of rest) await does.upload(x.id);
        return void (rest.length || say("nothing to upload: every packed decal is on the server"));
      }
      const d = find(which);
      const { url } = await ask({ do: "admin.upload", file: d.file });
      const r = await fetch(url, { method: "PUT", headers: { "content-type": "application/octet-stream" }, body: fs.readFileSync(at(d.id + ".bhg")), signal: AbortSignal.timeout(600000) });
      if (!r.ok) throw new Error(`the package did not go up (HTTP ${r.status})`);
      await ask({ do: "admin.put", id: d.id, file: d.file, size: d.size, sha256: d.sha256, key: d.key });
      save("decals.json", load("decals.json", []).map((/** @type {any} */ x) => (x.id === d.id ? { ...x, up: true } : x)));
      say(`${d.name} is on the server`);
    },
    async make(/** @type {string} */ which, /** @type {string} */ many, /** @type {string} */ label, /** @type {any} */ opt) {
      if (which === "all") {
        const list = load("decals.json", []);
        const waits = list.filter((/** @type {any} */ x) => !x.up);
        if (!list.length || waits.length) throw new Error(list.length ? `upload first: ${waits.map((/** @type {any} */ x) => x.name).join(", ")}` : "no packed decal");
        /** @type {string[]} */ const made = [];
        for (const x of list) made.push(...(await does.make(x.id, many, label, opt)));
        return made;
      }
      const d = find(which);
      const n = Number(many);
      if (!(Number.isInteger(n) && n > 0 && n <= 1000)) throw new Error("how many? 1 to 1000");
      const until = opt.until || null;
      if (until && !(/^\d{4}-\d\d-\d\d$/.test(until) && until >= new Date().toISOString().slice(0, 10))) throw new Error("--until needs a day that is still to come: 2027-01-31");
      const made = Array.from({ length: n }, codes.newCode);
      // written down here once the server knows them: a code in the list is one that works
      await ask({ do: "admin.add", gift: d.id, label: label || "", ends: until, hashes: made.map(codes.hashOf) });
      save("codes.json", [...load("codes.json", []), ...made.map((code) => ({ code, decal: d.id, label: label || "", made: new Date().toISOString().slice(0, 10), ...(until ? { until } : {}) }))]);
      say(`${n} code(s) for ${d.name}${label ? ` (${label})` : ""}, each works once:\n${made.join("\n")}`);
      return made;
    },
    async list(/** @type {string} */ what) {
      const there = new Map((await ask({ do: "admin.list" })).codes.map((/** @type {any} */ c) => [c.hash, c]));
      const names = new Map(load("decals.json", []).map((/** @type {any} */ d) => [d.id, d.name]));
      const w = String(what || "").toLowerCase();
      let free = 0;
      let shown = 0;
      for (const c of load("codes.json", [])) {
        const name = names.get(c.decal) || c.decal;
        if (w && ![c.label, name, c.decal].some((x) => String(x).toLowerCase() === w)) continue;
        const s = there.get(codes.hashOf(c.code));
        const is = !s ? "not on the server" : s.off ? "off" : s.used ? `used ${s.used_on}` : s.ends && s.ends < new Date().toISOString().slice(0, 10) ? "ended" : "free";
        if (is === "free") free++;
        shown++;
        // fetched often: somebody handed their recovery word around
        say(`${is.padEnd(17)}  ${c.code}  ${name}${c.label ? `  (${c.label})` : ""}${s && s.fetched > 5 ? `  fetched ${s.fetched} times` : ""}`);
      }
      say(`${shown} code(s), ${free} free`);
    },
    off: (/** @type {string} */ c) => turn(c, true),
    on: (/** @type {string} */ c) => turn(c, false),
    async replace(/** @type {string} */ c) {
      const code = findCode(c);
      const old = load("codes.json", []).find((/** @type {any} */ x) => x.code === code);
      if (!old) throw new Error("this code is not one of ours");
      const [next] = await does.make(old.decal, "1", old.label, {});
      await turn(code, true);
      return next;
    },
    async ping() {
      const r = await ask({ do: "ping" });
      say(`awake, with ${r.gifts} decal(s)`);
    },
  };
  async function turn(/** @type {string} */ c, /** @type {boolean} */ off) {
    const code = findCode(c);
    const r = await ask({ do: "admin.switch", hashes: [codes.hashOf(code)], off });
    if (!r.changed) throw new Error("the server does not know this code");
    say(`${code}: ${off ? "off" : "on"}`);
  }
  return does;
}

/** @param {string[]} argv */
async function main(argv) {
  /** @type {any} */ const opt = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith("--")) opt[argv[i].slice(2)] = argv[++i];
    else rest.push(argv[i]);
  }
  /** @type {any} */ const does = tool();
  const [what, a, b, c] = rest;
  if (!what || !Object.prototype.hasOwnProperty.call(does, what)) {
    console.log(/\/\*\*\n([\s\S]*?)\*\//.exec(fs.readFileSync(__filename, "utf8").replace(/\r/g, ""))?.[1].replace(/^ \* ?/gm, ""));
    process.exitCode = what ? 1 : 0;
    return;
  }
  await does[what](a, b, c, opt);
}

if (require.main === module)
  main(process.argv.slice(2)).catch((e) => {
    console.log(String((e && e.message) || e));
    process.exitCode = 1;
  });

module.exports = { tool, main };
