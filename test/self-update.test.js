"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const pkg = require("../core/boot/update-package");
const { applyStaged, devInstall } = require("../core/boot/apply-update");
const { SelfUpdater, pickRelease, toastFor } = require("../core/boot/self-update");
const { noticeFor } = require("../core/renderer/update-pill");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "bh-upd-"));
const put = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const read = (root, rel) => (fs.existsSync(path.join(root, rel)) ? fs.readFileSync(path.join(root, rel), "utf8") : null);

/** an installed release: install.json (release mode) and a few files */
function install(version, files, mode = "release") {
  const root = tmp();
  put(root, "install.json", JSON.stringify({ app: "RLC BoostHub", coreVersion: version, mode }));
  for (const [rel, text] of Object.entries(files)) put(root, rel, text);
  put(root, pkg.RELEASE_FILES, JSON.stringify({ version, files: Object.keys(files) }));
  return root;
}

/** a release: packages and a manifest, served by a fake GitHub */
function release(version, files, opts = {}) {
  const groups = new Map();
  const list = { version, files: Object.keys(files).sort() };
  const all = { ...files, [pkg.RELEASE_FILES]: JSON.stringify(list) };
  for (const [rel, text] of Object.entries(all)) {
    const id = pkg.packageOf(rel);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push({ path: rel, data: Buffer.from(text) });
  }
  const assets = {};
  const packages = [];
  for (const [id, group] of groups) {
    const { buffer, files: lst } = pkg.pack(id, group);
    const file = pkg.packageFile(id);
    assets[file] = opts.damage === id ? Buffer.concat([buffer, Buffer.from("x")]) : buffer;
    packages.push({ id, name: id, file, size: buffer.length, sha256: pkg.sha256(buffer), files: lst });
  }
  const manifest = { format: 1, version, packages };
  assets[pkg.MANIFEST_NAME] = manifest;
  const gh = {
    tag_name: `v${version}`,
    name: `RLC BoostHub v${version}`,
    prerelease: /-/.test(version),
    draft: false,
    body: "notes",
    html_url: `https://github.com/x/y/releases/tag/v${version}`,
    assets: Object.keys(assets).map((name) => ({ name, browser_download_url: `https://dl/${version}/${name}` })),
  };
  return { gh, assets, manifest };
}

function fakeGitHub(releases) {
  const calls = [];
  const get = async (url) => {
    calls.push(url);
    if (url.startsWith("https://api.github.com/")) return releases.map((r) => r.gh);
    const m = /^https:\/\/dl\/([^/]+)\/(.+)$/.exec(url);
    const r = m && releases.find((x) => x.manifest.version === m[1]);
    if (!r || !(m[2] in r.assets)) throw new Error(`HTTP 404 ${url}`);
    return r.assets[m[2]];
  };
  return { get, calls };
}

function fakeKernel(version, values = {}) {
  const actions = new Map();
  const handlers = {};
  const pushes = [];
  return {
    version,
    settings: { get: (o, k) => (k in values ? values[k] : k === "autoUpdate" || k === "updateBetas" ? true : undefined) },
    registerAction: (t, n, fn) => actions.set(`${t}.${n}`, fn),
    events: { on: (n, fn) => (handlers[n] = fn) },
    push: (n, d) => pushes.push([n, d]),
    matchRunning: () => false,
    actions,
    handlers,
    pushes,
    values,
  };
}

const timers = () => {
  const list = [];
  return { list, setTimeout: (fn, ms) => (list.push({ fn, ms }), list.length), clearTimeout: () => {} };
};
const noLog = { info() {}, warn() {}, error() {} };

// ------------------------------------------------------------------ packages

test("pack and unpack: same files back, damage and unsafe paths refused", () => {
  const files = [
    { path: "core/plugins/ranked/main.js", data: Buffer.from("a") },
    { path: "core/plugins/ranked/ui.js", data: Buffer.from("bb") },
  ];
  const { buffer, files: list } = pkg.pack("plugin:ranked", files);
  assert.equal(list[1].sha256, pkg.sha256("bb"));
  const back = pkg.unpack(buffer);
  assert.equal(back.id, "plugin:ranked");
  assert.deepEqual(back.files.map((f) => [f.path, f.data.toString()]), [["core/plugins/ranked/main.js", "a"], ["core/plugins/ranked/ui.js", "bb"]]);
  assert.throws(() => pkg.unpack(require("zlib").gzipSync(Buffer.from("xx"))), /short|broken|format/);
  const evil = pkg.pack("system", [{ path: "core/../../evil.js", data: Buffer.from("x") }]).buffer;
  assert.throws(() => pkg.unpack(evil), /refused/);
  for (const p of ["../x", "core/../x", "C:/x", "/core/x", "game/resources/app.asar", "data/saves/a.json", "core\\x"]) assert.equal(pkg.safePath(p), false, p);
  assert.equal(pkg.safePath("installer/install.js"), true);
  assert.equal(pkg.packageOf("core/assets/ranks/gold.png"), "assets");
  assert.equal(pkg.packageOf("core/kernel/kernel.js"), "system");
  assert.equal(pkg.packageFile("plugin:car-presets"), "bh-plugin-car-presets.pkg");
});

test("plan: only parts with changes, only changed files, removes what the old release had", () => {
  const r = release("0.3.0", { "core/kernel/a.js": "A2", "core/plugins/ranked/main.js": "R1", "core/plugins/bots/main.js": "B2" });
  const local = { "core/kernel/a.js": "A1", "core/plugins/ranked/main.js": "R1", "core/plugins/bots/main.js": "B1", "core/plugins/old/main.js": "O", [pkg.RELEASE_FILES]: "{}" };
  const sha = (rel) => (rel in local ? pkg.sha256(local[rel]) : null);
  const p = pkg.plan(r.manifest, sha, ["core/kernel/a.js", "core/plugins/old/main.js", "core/plugins/ranked/main.js", "data/saves/x.json"]);
  assert.deepEqual(p.packages.map((x) => x.id).sort(), ["plugin:bots", "system"]);
  assert.deepEqual(p.write.map((x) => x.path).sort(), [pkg.RELEASE_FILES, "core/kernel/a.js", "core/plugins/bots/main.js"].sort());
  assert.deepEqual(p.remove, ["core/plugins/old/main.js"]);
  assert.ok(p.bytes > 0);
  // unknown old release: nothing is removed
  assert.deepEqual(pkg.plan(r.manifest, sha, null).remove, []);
});

test("pickRelease: newest above this version with a manifest; betas only when wanted", () => {
  const list = [
    { tag_name: "v0.2.0-beta.3", prerelease: true, assets: [{ name: pkg.MANIFEST_NAME, browser_download_url: "u3" }] },
    { tag_name: "v0.2.0-beta.4", prerelease: true, assets: [] },
    { tag_name: "v0.1.9", prerelease: false, assets: [{ name: pkg.MANIFEST_NAME, browser_download_url: "u0" }] },
    { tag_name: "v0.2.0-beta.2", prerelease: true, draft: true, assets: [{ name: pkg.MANIFEST_NAME, browser_download_url: "u2" }] },
  ];
  assert.equal(pickRelease(list, "0.2.0-beta.1", true).version, "0.2.0-beta.3");
  assert.equal(pickRelease(list, "0.2.0-beta.1", false), null);
  assert.equal(pickRelease(list, "0.2.0-beta.3", true), null);
  assert.equal(pickRelease([...list, { tag_name: "v0.2.0", assets: [{ name: pkg.MANIFEST_NAME, browser_download_url: "s" }] }], "0.2.0-beta.1", false).version, "0.2.0");
});

// ------------------------------------------------------------------ the whole way: check, download, apply

test("update: check finds it, downloads only the changed parts, the next start puts them in", async () => {
  const root = install("0.2.0-beta.1", { "core/kernel/a.js": "A1", "core/plugins/ranked/main.js": "R1", "core/plugins/old/x.js": "O", "core/assets/big.png": "PIC", "installer/install.js": "I" });
  const r = release("0.2.0-beta.2", { "core/kernel/a.js": "A2", "core/plugins/ranked/main.js": "R2", "core/assets/big.png": "PIC", "installer/install.js": "I" });
  const gh = fakeGitHub([r]);
  const kernel = fakeKernel("0.2.0-beta.1");
  const updatesDir = path.join(root, "data", "rlc-core", "updates");
  const restarts = [];
  const t = timers();
  const u = new SelfUpdater({ kernel, installRoot: root, updatesDir, logger: noLog, get: gh.get, timers: t, restart: () => restarts.push(1) });
  u.start();
  assert.equal(t.list[0].ms, 20000, "first check a little after the start");
  const s = await u.check({ manual: false });
  assert.equal(s.phase, "ready");
  assert.equal(s.version, "0.2.0-beta.2");
  // the pictures did not change: their package was never fetched
  assert.ok(!gh.calls.some((c) => c.endsWith("bh-assets.pkg")));
  assert.ok(!gh.calls.some((c) => c.endsWith("bh-installer.pkg")));
  assert.ok(gh.calls.some((c) => c.endsWith("bh-plugin-ranked.pkg")));
  assert.deepEqual(kernel.pushes.map(([, d]) => d.phase).filter((p, i, a) => p !== a[i - 1]), ["checking", "available", "downloading", "ready"]);
  // nothing changed in the install yet
  assert.equal(read(root, "core/kernel/a.js"), "A1");

  kernel.actions.get("core.selfUpdate.restart")();
  assert.equal(restarts.length, 1);

  const logs = [];
  const res = applyStaged({ installRoot: root, updatesDir, log: (l, m) => logs.push(`${l} ${m}`) });
  assert.equal(res.applied, true);
  assert.equal(read(root, "core/kernel/a.js"), "A2");
  assert.equal(read(root, "core/plugins/ranked/main.js"), "R2");
  assert.equal(read(root, "core/plugins/old/x.js"), null, "a file the new release no longer has is gone");
  assert.equal(fs.existsSync(path.join(root, "core/plugins/old")), false);
  assert.equal(JSON.parse(read(root, "install.json")).coreVersion, "0.2.0-beta.2");
  const result = JSON.parse(read(updatesDir, "result.json"));
  assert.equal(result.ok, true);
  assert.equal(result.from, "0.2.0-beta.1");
  assert.equal(fs.existsSync(path.join(updatesDir, "staged")), false);
  assert.match(logs.join("\n"), /updated from 0.2.0-beta.1 to 0.2.0-beta.2/);

  // the next start: the window hears "installed", once
  const k2 = fakeKernel("0.2.0-beta.2");
  const u2 = new SelfUpdater({ kernel: k2, installRoot: root, updatesDir, logger: noLog, get: gh.get, timers: timers() });
  u2.start();
  assert.equal(u2.view().applied.version, "0.2.0-beta.2");
  k2.actions.get("core.selfUpdate.seen")();
  assert.equal(fs.existsSync(path.join(updatesDir, "result.json")), false);
  assert.equal((await u2.check({ manual: true })).phase, "none");
});

test("update: a damaged package stops the download; nothing is staged", async () => {
  const root = install("0.2.0-beta.1", { "core/plugins/ranked/main.js": "R1" });
  const gh = fakeGitHub([release("0.2.0-beta.2", { "core/plugins/ranked/main.js": "R2" }, { damage: "plugin:ranked" })]);
  const kernel = fakeKernel("0.2.0-beta.1");
  const updatesDir = path.join(root, "upd");
  const u = new SelfUpdater({ kernel, installRoot: root, updatesDir, logger: noLog, get: gh.get, timers: timers() });
  u.start();
  const s = await u.check({ manual: false });
  assert.equal(s.phase, "error");
  assert.match(s.error, /damaged/);
  assert.equal(fs.existsSync(path.join(updatesDir, "staged")), false);
  assert.equal(applyStaged({ installRoot: root, updatesDir }).applied, false);
  assert.equal(read(root, "core/plugins/ranked/main.js"), "R1");
});

test("apply: a staged file changed after the download puts everything back and sets the update aside", () => {
  const root = install("0.2.0-beta.1", { "core/a.js": "A1", "core/b.js": "B1" });
  const updatesDir = path.join(root, "upd");
  const staged = path.join(updatesDir, "staged");
  put(staged, "files/core/a.js", "A2");
  put(staged, "files/core/b.js", "B2-tampered");
  put(staged, "ready.json", JSON.stringify({ version: "0.2.0-beta.2", from: "0.2.0-beta.1", write: [{ path: "core/a.js", sha256: pkg.sha256("A2") }, { path: "core/b.js", sha256: pkg.sha256("B2") }], remove: [] }));
  const r = applyStaged({ installRoot: root, updatesDir });
  assert.equal(r.applied, false);
  assert.equal(read(root, "core/a.js"), "A1");
  assert.equal(read(root, "core/b.js"), "B1");
  assert.ok(fs.existsSync(path.join(staged, "failed.json")), "not tried again at the next start");
  assert.equal(JSON.parse(read(updatesDir, "result.json")).ok, false);
  assert.equal(applyStaged({ installRoot: root, updatesDir }).applied, false);
});

test("apply: a file that cannot be written mid-way puts back the ones already written", () => {
  const root = install("0.2.0-beta.1", { "core/a.js": "A1", "core/b.js": "B1" });
  const updatesDir = path.join(root, "upd");
  const staged = path.join(updatesDir, "staged");
  put(staged, "files/core/a.js", "A2");
  put(staged, "files/core/new.js", "N");
  put(staged, "files/core/b.js", "B2");
  put(staged, "ready.json", JSON.stringify({ version: "0.2.0-beta.2", from: "0.2.0-beta.1", write: ["core/a.js", "core/new.js", "core/b.js"].map((p) => ({ path: p, sha256: pkg.sha256(read(staged, `files/${p}`)) })), remove: [] }));
  // core/b.js is a folder now: writing it fails after a.js and new.js went in
  fs.rmSync(path.join(root, "core/b.js"));
  fs.mkdirSync(path.join(root, "core/b.js"));
  put(root, "core/b.js/keep.txt", "k");
  const r = applyStaged({ installRoot: root, updatesDir });
  assert.equal(r.applied, false);
  assert.equal(read(root, "core/a.js"), "A1");
  assert.equal(read(root, "core/new.js"), null);
});

test("never on a developer install", async () => {
  const root = install("0.2.0-beta.1", { "core/a.js": "A1" }, "dev");
  assert.match(devInstall(root), /developer/);
  const updatesDir = path.join(root, "upd");
  put(updatesDir, "staged/files/core/a.js", "A2");
  put(updatesDir, "staged/ready.json", JSON.stringify({ version: "0.2.0-beta.2", from: "0.2.0-beta.1", write: [{ path: "core/a.js", sha256: pkg.sha256("A2") }], remove: [] }));
  assert.equal(applyStaged({ installRoot: root, updatesDir }).applied, false);
  assert.equal(read(root, "core/a.js"), "A1");
  const gh = fakeGitHub([]);
  const u = new SelfUpdater({ kernel: fakeKernel("0.2.0-beta.1"), installRoot: root, updatesDir, logger: noLog, get: gh.get, timers: timers() });
  u.start();
  assert.equal((await u.check({ manual: true })).phase, "dev");
  assert.equal(gh.calls.length, 0);
});

test("automatic updates off: no network until the player checks; the setup wizard holds the first check", async () => {
  const root = install("0.2.0-beta.1", { "core/a.js": "A1" });
  const gh = fakeGitHub([release("0.2.0-beta.2", { "core/a.js": "A2" })]);
  const kernel = fakeKernel("0.2.0-beta.1", { autoUpdate: false });
  const t = timers();
  const u = new SelfUpdater({ kernel, installRoot: root, updatesDir: path.join(root, "upd"), logger: noLog, get: gh.get, timers: t });
  u.start();
  assert.equal(u.view().phase, "off");
  assert.equal(t.list.length, 0, "no automatic check planned");
  assert.equal((await u.check({ manual: false })).phase, "off");
  assert.equal(gh.calls.length, 0);
  // "Check now": finds it, but does not download by itself
  const s = await u.check({ manual: true });
  assert.equal(s.phase, "available");
  assert.ok(!gh.calls.some((c) => c.endsWith(".pkg")));
  assert.equal((await u.download()).phase, "ready");

  // on, with the wizard open: the planned check waits
  const k2 = fakeKernel("0.2.0-beta.1");
  const t2 = timers();
  const gh2 = fakeGitHub([release("0.2.0-beta.2", { "core/a.js": "A2" })]);
  const u2 = new SelfUpdater({ kernel: k2, installRoot: install("0.2.0-beta.1", { "core/a.js": "A1" }), updatesDir: path.join(tmp(), "upd"), logger: noLog, get: gh2.get, timers: t2 });
  u2.start();
  k2.actions.get("core.selfUpdate.hold")({ on: true });
  t2.list[0].fn();
  assert.equal(gh2.calls.length, 0);
  // switched off in the wizard, then closed: still nothing
  k2.values.autoUpdate = false;
  k2.handlers["settings:changed:core"]({ key: "autoUpdate", value: false });
  k2.actions.get("core.selfUpdate.hold")({ on: false });
  assert.equal(u2.view().phase, "off");
  assert.equal(gh2.calls.length, 0);
});

test("the notice and the toast say what is going on", () => {
  const base = { current: "0.2.0-beta.1", version: "0.2.0-beta.2", parts: ["System", "Ranked"], bytes: 300000, done: 150000 };
  assert.equal(noticeFor({ ...base, phase: "off" }), null);
  assert.equal(noticeFor({ ...base, phase: "dev" }), null);
  assert.equal(noticeFor({ ...base, phase: "none" }), null);
  assert.ok(noticeFor({ ...base, phase: "none" }, { lastNone: true }).auto);
  assert.match(noticeFor({ ...base, phase: "checking" }).title.de, /Suche/);
  const dl = noticeFor({ ...base, phase: "downloading" });
  assert.equal(dl.progress, 50);
  assert.match(dl.text.en, /System, Ranked/);
  assert.equal(noticeFor({ ...base, phase: "ready" }).button.action, "selfUpdate.restart");
  assert.equal(noticeFor({ ...base, phase: "available" }).button.action, "selfUpdate.download");
  assert.equal(noticeFor({ ...base, phase: "ready" }, { dismissed: "ready:0.2.0-beta.2" }), null);
  assert.match(noticeFor({ ...base, phase: "none", applied: { ok: true, version: "0.2.0-beta.2", from: "0.2.0-beta.1" } }).title.en, /is installed/);
  assert.match(noticeFor({ ...base, phase: "none", applied: { ok: false, version: "0.2.0-beta.2" } }).text.de, /wie vorher/);
  assert.match(toastFor({ ...base, phase: "none" }).de, /aktuell/);
});

test("apply: an update downloaded for an older version is set aside after a newer ZIP install", () => {
  const root = install("0.2.0-beta.3", { "core/a.js": "A3", "core/package.json": JSON.stringify({ version: "0.2.0-beta.3" }) });
  const updatesDir = path.join(root, "upd");
  put(updatesDir, "staged/files/core/a.js", "A2");
  put(updatesDir, "staged/ready.json", JSON.stringify({ version: "0.2.0-beta.2", from: "0.2.0-beta.1", write: [{ path: "core/a.js", sha256: pkg.sha256("A2") }], remove: [] }));
  assert.equal(applyStaged({ installRoot: root, updatesDir }).applied, false);
  assert.equal(read(root, "core/a.js"), "A3");
  assert.equal(fs.existsSync(path.join(updatesDir, "staged")), false);
});

test("an install whose installer stopped before install.json still updates; a repository does not", () => {
  const os = require("os");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-noinfo-"));
  for (const d of ["core", "game", "installer", "data"]) fs.mkdirSync(path.join(root, d), { recursive: true });
  assert.equal(devInstall(root), null, "core, game and installer copies: an installed BoostHub");
  fs.mkdirSync(path.join(root, ".git"));
  assert.match(devInstall(root), /not an installed/, "a repository: never");
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), "bh-bare-"));
  fs.mkdirSync(path.join(bare, "core"));
  assert.match(devInstall(bare), /not an installed/, "only a core folder: not an install");
});

// ------------------------------------------------------------------ before Rocket League opens

/** a hub that starts, with a GitHub that has 0.2.0-beta.2 */
function starting(over = {}) {
  const root = install("0.2.0-beta.1", { "core/a.js": "old" });
  const rel = release("0.2.0-beta.2", { "core/a.js": "new" });
  const gh = fakeGitHub(over.none ? [] : [rel]);
  const k = fakeKernel("0.2.0-beta.1", over.values || {});
  let restarts = 0;
  const make = (extra = {}) => new SelfUpdater({ kernel: k, installRoot: root, updatesDir: path.join(root, "upd"), logger: { info() {}, warn() {}, error() {} }, get: over.get || gh.get, restart: () => restarts++, timers: { setTimeout: () => 0, clearTimeout() {} }, ...extra });
  const quick = { sleep: () => new Promise((r) => setImmediate(r)) };
  return { root, make, quick, calls: gh.calls, restarts: () => restarts };
}

test("first: an update goes in before Rocket League opens, and everybody who asks waits for the same answer", async () => {
  const x = starting();
  const u = x.make();
  const [a, b] = await Promise.all([u.first(x.quick), u.first()]);
  assert.deepEqual([a, b], ["restart", "restart"]);
  assert.equal(x.restarts(), 1);
  assert.equal(u.waiting, false);
  assert.ok(fs.existsSync(path.join(x.root, "upd", "staged", "ready.json")));
});

test("first: nothing new, updates off, the first start of all, Rocket League open: it opens as always", async () => {
  const none = starting({ none: true });
  assert.equal(await none.make().first(none.quick), "go");
  for (const [over, o] of [[{ values: { autoUpdate: false } }, {}], [{}, { setUp: async () => false }], [{}, { open: async () => true }]]) {
    const x = starting(over);
    assert.equal(await x.make().first({ ...x.quick, ...o }), "go");
    assert.equal(x.calls.length, 0, "nothing is fetched");
    assert.equal(x.restarts(), 0);
  }
});

test("first: no answer, a download that stands still and a player who does not wait do not keep Rocket League closed", async () => {
  let t = 0;
  const clock = { now: () => (t += 1000), sleep: () => new Promise((r) => setImmediate(r)) };
  const silent = starting({ get: () => new Promise(() => {}) });
  assert.equal(await silent.make().first(clock), "go");
  const y = starting();
  const u = y.make();
  u.skip();
  assert.equal(await u.first(y.quick), "go");
  assert.equal(y.restarts(), 0);
  const offline = starting({ get: async () => { throw new Error("no connection"); } });
  assert.equal(await offline.make().first(offline.quick), "go");
});

test("first: an update that did not go in starts BoostHub only once, and an open career is left alone", async () => {
  const x = starting();
  assert.equal(await x.make().first(x.quick), "restart");
  fs.rmSync(path.join(x.root, "upd", "staged"), { recursive: true, force: true }); // it was set aside
  assert.equal(await x.make().first(x.quick), "go");
  assert.equal(x.restarts(), 1);
  const y = starting();
  assert.equal(await y.make().first({ ...y.quick, free: () => false }), "go");
  assert.equal(y.restarts(), 0);
});
