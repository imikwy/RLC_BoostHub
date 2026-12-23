"use strict";
// sealed releases: who has a code gets them, nobody else can open them or even hears of them

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const access = require("../core/boot/access");
const pkg = require("../core/boot/update-package");
const { applyStaged } = require("../core/boot/apply-update");
const { SelfUpdater } = require("../core/boot/self-update");
const { sealUpdate } = require("../scripts/make-release");
const { lineOf } = require("../core/renderer/access-card");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "bh-acc-"));
const noLog = { info() {}, warn() {}, debug() {}, error() {} };
const A = access.create("SUP");
const B = access.create("ale");

function install(version, text) {
  const root = tmp();
  fs.mkdirSync(path.join(root, "core/plugins/x"), { recursive: true });
  fs.writeFileSync(path.join(root, "install.json"), JSON.stringify({ app: "RLC BoostHub", coreVersion: version, mode: "release" }));
  fs.writeFileSync(path.join(root, "core/plugins/x/main.js"), text);
  fs.writeFileSync(path.join(root, pkg.RELEASE_FILES), JSON.stringify({ version, files: ["core/plugins/x/main.js"] }));
  return root;
}
/** a release's files on disk (name -> bytes): open as make-release writes it, or sealed for these codes */
async function build(version, text, codes) {
  const dir = tmp();
  const files = [{ path: "core/plugins/x/main.js", data: Buffer.from(text) }];
  const { buffer, files: list } = pkg.pack("plugin:x", files);
  fs.writeFileSync(path.join(dir, "bh-plugin-x.pkg"), buffer);
  fs.writeFileSync(path.join(dir, pkg.MANIFEST_NAME), JSON.stringify({ format: 1, version, packages: [{ id: "plugin:x", name: "Secret plugin", file: "bh-plugin-x.pkg", size: buffer.length, sha256: pkg.sha256(buffer), files: list }] }));
  let from = dir;
  if (codes) await sealUpdate(version, dir, (from = tmp()), codes);
  return { version, files: Object.fromEntries(fs.readdirSync(from).map((f) => [f, fs.readFileSync(path.join(from, f))])) };
}
function gitHub(releases) {
  const calls = [];
  const get = async (url, o = {}) => {
    calls.push(url);
    if (/api\.github/.test(url)) return releases.map((r) => ({ tag_name: "v" + r.version, name: "v" + r.version, prerelease: true, assets: Object.keys(r.files).map((n) => ({ name: n, browser_download_url: `https://dl/${r.version}/${n}` })) }));
    const [, v, n] = /dl\/([^/]+)\/(.+)$/.exec(url);
    const buf = releases.find((r) => r.version === v).files[n];
    return o.json ? JSON.parse(buf.toString("utf8")) : buf;
  };
  return { get, calls };
}
function hub(root, version, gh, betas = true) {
  const emitted = [];
  const kernel = { version, settings: { get: (o, k) => (k === "updateBetas" ? betas : k === "autoUpdate" ? false : undefined) }, push() {}, registerAction() {}, matchRunning: () => false, events: { on() {}, emit: (n, x) => emitted.push([n, x]) } };
  const u = new SelfUpdater({ kernel, installRoot: root, updatesDir: path.join(root, "upd"), logger: noLog, get: gh.get, timers: { setTimeout: () => 1, clearTimeout() {} } });
  return { u, emitted };
}
const until = async (fn) => {
  for (let i = 0; i < 400 && !fn(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(fn());
};

test("access: codes are read however they are typed, and only shown in part", () => {
  assert.match(A, /^BH-SUP(-[2-9A-HJKMNP-Z]{4}){4}$/);
  assert.ok(access.looksRight(" " + A.toLowerCase().replace(/-/g, "\u2013") + " "));
  assert.ok(!access.looksRight("hello") && !access.looksRight("BH-12"));
  assert.ok(!access.masked(A).includes(A.split("-")[3]));
});

test("access: a sealed release says nothing about what is in it", async () => {
  const r = await build("1.0.0-beta.3", "SECRET-CONTENT", [A, B]);
  assert.deepEqual(Object.keys(r.files).sort(), ["access-01.bin", access.MANIFEST_BIN, access.HEADER_NAME].sort());
  const all = Object.values(r.files).map((b) => b.toString("latin1")).join("\n");
  for (const x of ["SECRET-CONTENT", "Secret plugin", "main.js", "bh-plugin", A, B]) assert.ok(!all.includes(x), x);
  const head = JSON.parse(r.files[access.HEADER_NAME]);
  assert.equal(head.slots.length, 2);
  assert.equal(await access.open(head, access.create("SUP")), null);
  assert.ok((await access.open(head, A.toLowerCase())).equals(await access.open(head, B)), "every code opens the same key");
});

test("access: without a code the release is not there; with it, it comes and goes in", async () => {
  const gh = gitHub([await build("1.0.0-beta.2", "PUBLIC"), await build("1.0.0-beta.3", "SEALED", [A])]);
  const plain = install("1.0.0-beta.2", "PUBLIC");
  const no = hub(plain, "1.0.0-beta.2", gh);
  assert.equal((await no.u.check({ manual: true })).phase, "none");
  assert.ok(!gh.calls.some((c) => /beta\.3/.test(c)), "nothing of it was even asked for");

  assert.equal((await no.u.setCode("BH-nonsense")).why, "format");
  assert.equal((await no.u.setCode(access.create("SUP"))).why, "wrong");
  assert.equal(no.u.view().access, null, "a wrong code is not kept");

  const r = await no.u.setCode(A.toLowerCase());
  assert.deepEqual([r.ok, r.why], [true, ""]);
  await until(() => no.u.view().phase === "ready");
  assert.equal(no.u.view().version, "1.0.0-beta.3");
  assert.equal(no.u.hasAccess(), true);
  assert.deepEqual(no.emitted.at(-1), ["core:access", { ok: true }]);
  assert.ok(!JSON.stringify(no.u.view()).includes(A), "the window never gets the code back");
  assert.equal(applyStaged({ installRoot: plain, updatesDir: path.join(plain, "upd") }).applied, true);
  assert.equal(fs.readFileSync(path.join(plain, "core/plugins/x/main.js"), "utf8"), "SEALED");

  // the next one comes by itself, also with "beta versions" off; the code is still there after a restart
  const gh2 = gitHub([await build("1.0.0-beta.2", "PUBLIC"), await build("1.0.0-beta.4", "SEALED-4", [B, A])]);
  const later = hub(plain, "1.0.0-beta.3", gh2, false);
  assert.equal((await later.u.check({ manual: true })).version, "1.0.0-beta.4");
  assert.equal((await later.u.download()).phase, "ready");
});

test("access: a code that was switched off opens nothing new, public releases still come", async () => {
  const root = install("1.0.0-beta.3", "OLD");
  const gh = gitHub([await build("1.0.0-beta.4", "SEALED", [B]), await build("1.0.0-beta.5", "PUBLIC-5")]);
  const { u } = hub(root, "1.0.0-beta.3", gh);
  u.keepCode(A, true);
  assert.equal((await u.check({ manual: true })).version, "1.0.0-beta.5");
  assert.equal(u.view().sealed, false);
  const only = hub(root, "1.0.0-beta.3", gitHub([await build("1.0.0-beta.4", "SEALED", [B])]));
  assert.equal((await only.u.check({ manual: true })).phase, "none");
});

test("access: a public release newer than the sealed one wins; a broken sealed one does not keep it away", async () => {
  const root = install("1.0.0-beta.2", "OLD");
  const sealed = await build("1.0.0-beta.4", "SEALED", [A]);
  sealed.files[access.MANIFEST_BIN] = Buffer.from("broken, much too short or not what it was at all");
  const { u } = hub(root, "1.0.0-beta.2", gitHub([sealed, await build("1.0.0-beta.3", "PUBLIC")]));
  u.keepCode(A, true);
  assert.equal((await u.check({ manual: true })).version, "1.0.0-beta.3");
  const two = hub(root, "1.0.0-beta.2", gitHub([await build("1.0.0-beta.3", "SEALED", [A]), await build("1.0.0-beta.4", "PUBLIC")]));
  two.u.keepCode(A, true);
  assert.equal((await two.u.check({ manual: true })).sealed, false);
});

test("access: a code before there is a release for it is kept, no net is not a wrong code", async () => {
  const root = install("1.0.0-beta.2", "OLD");
  const { u } = hub(root, "1.0.0-beta.2", gitHub([await build("1.0.0-beta.2", "PUBLIC")]));
  assert.deepEqual([(await u.setCode(A)).why, u.view().access.ok], ["none", null]);
  assert.match(lineOf(u.view(), "")[1].en, /comes by itself/);
  u.forgetCode();
  assert.equal(u.view().access, null);
  const off = hub(root, "1.0.0-beta.2", { get: async () => { throw new Error("offline"); } });
  assert.equal((await off.u.setCode(A)).why, "net");
});
