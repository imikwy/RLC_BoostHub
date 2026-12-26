"use strict";

// The uninstall (installer/uninstall.js, uninstall.cmd, desktop.ps1 "remove", the setup plugin's button). Every test
// works on folders of its own in %TEMP%: never the real install, Desktop, Documents, registry or BakkesMod, and it
// never stops a program.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");
const lib = require("../installer/lib");
const un = require("../installer/uninstall");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `rlc-un-${name}-`));
const W = path.win32;

// ------------------------------------------------------------------------------------------------ what may go

test("uninstall: removes only a BoostHub install, never a drive, a user folder, RL Career Hub or a checkout", () => {
  const has = (...names) => (n) => names.includes(n);
  const info = { app: "RLC BoostHub", hubDir: "C:\\Programs\\RL Career Hub" };
  const ok = { root: "C:\\Users\\a\\Documents\\RL Career Core", info, has: has("core", "game", "install.json"), protectedDirs: ["C:\\Users\\a", "C:\\Users\\a\\Documents", "C:\\Users\\a\\Desktop"] };
  assert.equal(lib.uninstallRefusal(ok), null);
  assert.equal(lib.uninstallRefusal({ ...ok, info: { app: "RL Career Core" } }), null, "an install of the old name");
  assert.equal(lib.uninstallRefusal({ ...ok, root: "C:\\" }), "root");
  assert.equal(lib.uninstallRefusal({ ...ok, root: "D:" }), "root");
  assert.equal(lib.uninstallRefusal({ ...ok, root: "relative\\x" }), "root");
  assert.equal(lib.uninstallRefusal({ ...ok, info: null }), "noInstall", "no install.json");
  assert.equal(lib.uninstallRefusal({ ...ok, info: { app: "Something else" } }), "noInstall");
  assert.equal(lib.uninstallRefusal({ ...ok, has: has("install.json") }), "noInstall", "neither core nor game");
  assert.equal(lib.uninstallRefusal({ ...ok, has: has("core", ".git") }), "repo");
  assert.equal(lib.uninstallRefusal({ ...ok, root: "C:\\Users\\a\\Documents" }), "protected");
  assert.equal(lib.uninstallRefusal({ ...ok, root: "C:\\Users" }), "protected", "a user folder is inside it");
  assert.equal(lib.uninstallRefusal({ ...ok, root: "C:\\Programs" }), "hub", "RL Career Hub is inside it");
  assert.equal(lib.uninstallRefusal({ ...ok, root: "c:\\programs\\rl career hub\\" }), "hub");
  assert.equal(lib.isInside("C:\\a\\b", "C:\\a"), true);
  assert.equal(lib.isInside("C:\\a", "C:\\a"), false);
  assert.equal(lib.isInside("C:\\ab", "C:\\a"), false);
});

test("uninstall: the backup's name, what a copy of the data leaves out", () => {
  assert.equal(lib.backupFolderName(new Date(2026, 11, 20, 9, 5)), "RLC BoostHub backup 2026-12-20 09-05");
  for (const rel of ["Cache\\x", "GPUCache\\a", "Code Cache\\js\\1", "lockfile", "x.log", "logs\\a.log"]) assert.equal(lib.skipData(rel), true, rel);
  for (const rel of ["saves\\career.json", "rlc-core\\settings.json", "Local Storage\\leveldb\\1.ldb"]) assert.equal(lib.skipData(rel), false, rel);
  assert.equal(un.parseAnswer("1"), "keep");
  assert.equal(un.parseAnswer(" 2\r\n"), "delete");
  assert.equal(un.parseAnswer("3"), "cancel");
  assert.equal(un.parseAnswer("yes"), null);
  assert.equal(un.parseAnswer(null), null);
  assert.equal(un.formatSize(0, "en"), "0 B");
  assert.equal(un.formatSize(3.5 * 1024 * 1024, "de"), "3,5 MB");
  assert.equal(un.formatSize(45 * 1024 * 1024, "en"), "45 MB");
  const lines = "12|C:\\BH\\game\\RL Career Hub.exe\r\n13|C:\\Programs\\RL Career Hub\\RL Career Hub.exe\r\n14|C:\\BH\\game\\RL Career Hub.exe\r\n15|\r\nnoise";
  assert.deepEqual(un.pidsUnder(lines, "C:\\BH\\game", 14), [12], "only BoostHub's copy, never the plain game or itself");
});

// ------------------------------------------------------------------------------------------------ removing

test("uninstall: removeTree deletes all, read-only files too, and a link only as the link", { skip: process.platform !== "win32" }, () => {
  const T = tmp("tree");
  try {
    const root = path.join(T, "Install");
    const outside = path.join(T, "Repository");
    fs.mkdirSync(path.join(root, "data", "saves"), { recursive: true });
    fs.mkdirSync(path.join(outside, "core"), { recursive: true });
    fs.writeFileSync(path.join(outside, "core", "main.js"), "keep me");
    fs.writeFileSync(path.join(root, "data", "saves", "a.json"), "{}");
    fs.writeFileSync(path.join(root, "readonly.txt"), "x");
    fs.chmodSync(path.join(root, "readonly.txt"), 0o444);
    // a developer install: core\ is a junction to the repository
    fs.symlinkSync(path.join(outside, "core"), path.join(root, "core"), "junction");
    assert.equal(fs.lstatSync(path.join(root, "core")).isSymbolicLink(), true, "Node sees a junction as a link");
    const r = un.removeTree(root);
    assert.deepEqual(r.failed, []);
    assert.equal(fs.existsSync(root), false);
    assert.equal(fs.readFileSync(path.join(outside, "core", "main.js"), "utf8"), "keep me", "what the link pointed to is untouched");
    // keep: the game copy in use as the runtime stays, the rest goes, and that is no failure
    fs.mkdirSync(path.join(root, "game"), { recursive: true });
    fs.mkdirSync(path.join(root, "core"), { recursive: true });
    fs.writeFileSync(path.join(root, "game", "RL Career Hub.exe"), "x");
    fs.writeFileSync(path.join(root, "core", "a.js"), "x");
    const k = un.removeTree(root, { keep: [path.join(root, "game")] });
    assert.deepEqual(k.failed, []);
    assert.deepEqual(fs.readdirSync(root), ["game"]);
    assert.ok(fs.existsSync(path.join(root, "game", "RL Career Hub.exe")));
    assert.deepEqual(un.removeTree(path.join(T, "not-there")).failed, [], "nothing there: nothing to do");
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test("uninstall: the saves' size counts what a copy takes, not the caches", () => {
  const T = tmp("size");
  try {
    fs.mkdirSync(path.join(T, "saves"), { recursive: true });
    fs.mkdirSync(path.join(T, "Cache"), { recursive: true });
    fs.writeFileSync(path.join(T, "saves", "a.json"), "x".repeat(1000));
    fs.writeFileSync(path.join(T, "Cache", "big"), "x".repeat(50000));
    fs.writeFileSync(path.join(T, "main.log"), "x".repeat(50000));
    assert.equal(un.dataSize(T), 1000);
    assert.equal(un.dataSize(path.join(T, "nothing")), 0);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------------------------------------ the scripts

test("uninstall: launcher and window script are ASCII, LF-safe, run from %TEMP%, ask nothing themselves", () => {
  const bat = lib.uninstallLauncher("RLC BoostHub");
  assert.ok(!/[^\x00-\x7f]/.test(bat), "ASCII");
  assert.ok(bat.split("\r\n").length > 4 && !/[^\r]\n/.test(bat), "CRLF");
  assert.ok(!/^\s*:[a-z]/im.test(bat) && !/\bgoto\b/i.test(bat), "no labels, no goto");
  assert.ok(bat.includes('copy /y "%~dp0installer\\uninstall.cmd" "%TEMP%\\rlc-boosthub-uninstall.cmd"'), "the window script goes to %TEMP% first");
  assert.ok(bat.includes('"%TEMP%\\rlc-boosthub-uninstall.cmd" "%~dp0." %*'), "and gets the install folder");

  const cmd = read("installer/uninstall.cmd");
  assert.ok(!/[^\x00-\x7f]/.test(fs.readFileSync(path.join(ROOT, "installer/uninstall.cmd"), "latin1")), "ASCII");
  const code = cmd.split(/\r?\n/).filter((l) => !/^\s*rem\b/i.test(l));
  assert.ok(!code.some((l) => /^\s*:[a-z]/i.test(l)), "no labels");
  assert.ok(!/set\s+\/p/i.test(code.join("\n")), "it asks nothing itself (uninstall.js does)");
  assert.equal(code.filter((l) => /\bgoto\b/i.test(l)).length, 1, "goto only in the last line's self-delete");
  assert.match(code.filter(Boolean).pop() || "", /^\(goto\) 2>nul & del "%~f0"$/, "it deletes itself at the end");
  assert.ok(cmd.includes('cd /d "%TEMP%"'), "never inside the install folder");
  assert.ok(cmd.includes('if /i not "%~nx0"=="rlc-boosthub-uninstall.cmd"'), "started where it lies: hands over to its copy in %TEMP%");
  assert.ok(cmd.includes("ELECTRON_RUN_AS_NODE=1") && cmd.includes('installer\\uninstall.js" --root "%BH_ROOT%" %*'));
  assert.ok(cmd.includes('if "%BH_RC%"=="3"') && cmd.includes('rd /s /q "%BH_ROOT%\\game"'), "the game copy goes after its runtime ended");
  // the release ships both, the installer writes the launcher
  const { INSTALL_NEEDS } = require("../scripts/make-release.js");
  assert.ok(INSTALL_NEEDS.includes("installer/uninstall.js") && INSTALL_NEEDS.includes("installer/uninstall.cmd"));
  assert.ok(read("installer/install.js").includes("lib.uninstallLauncher(APP_NAME)"));
});

test("desktop.ps1 remove: our shortcuts go, the plain game's icon starts the plain game, others untouched", { skip: process.platform !== "win32" }, () => {
  const T = tmp("desk");
  const root = path.join(T, "Install Ü");
  const hub = path.join(T, "Programs", "RL Career Hub");
  const gone = path.join(T, "Gone", "RL Career Hub");
  const other = path.join(T, "Other", "RL Career Hub");
  const desk = path.join(T, "Desktop");
  for (const d of [path.join(root, "game"), hub, other, desk]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(root, "install.json"), "{}");
  for (const d of [path.join(root, "game"), hub, other]) fs.writeFileSync(path.join(d, "RL Career Hub.exe"), "x");
  const ps = (cmd) => cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding $false;" + cmd], { encoding: "utf8", windowsHide: true });
  const q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const make = (name, target) => `$s=$sh.CreateShortcut(${q(path.join(desk, name))});$s.TargetPath=${q(target)};$s.Save();`;
  ps(
    "$sh=New-Object -ComObject WScript.Shell;" +
      make("RL Career Hub.lnk", path.join(hub, "RL Career Hub.exe")) +
      make("Addon copy.lnk", path.join(other, "RL Career Hub.exe")) +
      make("RLC BoostHub.lnk", path.join(root, "game", "RL Career Hub.exe")) +
      make("BoostHub.lnk", path.join(other, "RL Career Hub.exe"))
  );
  const look = (name) => JSON.parse(ps(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(path.join(desk, name))});ConvertTo-Json -Compress @{t=$s.TargetPath;a=$s.Arguments}`));
  const run = (mode, hubDir) =>
    cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "installer", "desktop.ps1")], {
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, BH_ROOT: root, BH_HUBDIR: hubDir, BH_DESKTOP: desk, BH_LAYERS: "HKCU:\\Software\\BoostHubTest-not-there\\Layers", BH_MODE: mode },
    });
  try {
    assert.match(run("on", hub), /CHANGED=boosthub:RL Career Hub\.lnk/);
    const out = run("remove", hub);
    assert.match(out, /CHANGED=removed:RLC BoostHub\.lnk/);
    assert.match(out, /CHANGED=plain:RL Career Hub\.lnk/);
    assert.match(out, /OK=1/);
    assert.equal(fs.existsSync(path.join(desk, "RLC BoostHub.lnk")), false);
    const plain = look("RL Career Hub.lnk");
    assert.ok(lib.samePath(plain.t, path.join(hub, "RL Career Hub.exe")), plain.t);
    assert.equal(plain.a, "");
    assert.ok(lib.samePath(look("Addon copy.lnk").t, path.join(other, "RL Career Hub.exe")), "another mod's copy stays");
    assert.ok(fs.existsSync(path.join(desk, "BoostHub.lnk")), "an old name that starts something else stays");
    assert.doesNotMatch(run("remove", hub), /CHANGED=/, "nothing left to do");
    // the plain game is gone too: the shortcut we changed goes instead of pointing at nothing
    assert.match(run("on", hub), /CHANGED=boosthub:RL Career Hub\.lnk/);
    assert.match(run("remove", gone), /CHANGED=/, "with a hub folder that is gone nothing points at it");
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test("desktop.ps1 remove: a changed shortcut whose plain game is gone is deleted", { skip: process.platform !== "win32" }, () => {
  const T = tmp("desk2");
  const root = path.join(T, "Install");
  const hub = path.join(T, "Programs", "RL Career Hub");
  const desk = path.join(T, "Desktop");
  for (const d of [path.join(root, "game"), hub, desk]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(root, "install.json"), "{}");
  for (const d of [path.join(root, "game"), hub]) fs.writeFileSync(path.join(d, "RL Career Hub.exe"), "x");
  const env = (mode) => ({ ...process.env, BH_ROOT: root, BH_HUBDIR: hub, BH_DESKTOP: desk, BH_LAYERS: "HKCU:\\Software\\BoostHubTest-not-there\\Layers", BH_MODE: mode });
  const run = (mode) => cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "installer", "desktop.ps1")], { encoding: "utf8", windowsHide: true, env: env(mode) });
  try {
    cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `$s=(New-Object -ComObject WScript.Shell).CreateShortcut('${path.join(desk, "RL Career Hub.lnk").replace(/'/g, "''")}');$s.TargetPath='${path.join(hub, "RL Career Hub.exe").replace(/'/g, "''")}';$s.Save()`], { windowsHide: true });
    assert.match(run("on"), /CHANGED=boosthub:RL Career Hub\.lnk/);
    fs.rmSync(hub, { recursive: true, force: true });
    assert.match(run("remove"), /CHANGED=removed:RL Career Hub\.lnk/);
    assert.equal(fs.existsSync(path.join(desk, "RL Career Hub.lnk")), false);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------------------------------------ the whole run

/** a fake install in a folder of its own: no BakkesMod part, so the real BakkesMod is never looked at */
function fakeInstall(T) {
  const root = path.join(T, "RL Career Core");
  for (const d of ["game", "core", "plugins\\mine", "data\\saves", "data\\Cache", "logs", "installer"]) fs.mkdirSync(path.join(root, d), { recursive: true });
  for (const f of fs.readdirSync(path.join(ROOT, "installer"))) fs.copyFileSync(path.join(ROOT, "installer", f), path.join(root, "installer", f));
  fs.writeFileSync(path.join(root, "install.json"), JSON.stringify({ app: "RLC BoostHub", hubDir: path.join(T, "Programs", "RL Career Hub") }));
  fs.writeFileSync(path.join(root, "game", "RL Career Hub.exe"), "x");
  fs.writeFileSync(path.join(root, "data", "saves", "career.json"), '{"a":1}');
  fs.writeFileSync(path.join(root, "data", "Cache", "big"), "cache");
  fs.writeFileSync(path.join(root, "plugins", "mine", "plugin.json"), "{}");
  fs.writeFileSync(path.join(root, "logs", "core.log"), "log");
  return root;
}

/** uninstall.js as uninstall.cmd runs it, but with Node, its own %TEMP%, Desktop, Documents and registry key */
function runUninstall(T, root, args, input, keyboard = true) {
  const temp = path.join(T, "temp");
  const docs = path.join(T, "Documents");
  for (const d of [temp, docs, path.join(T, "Desktop"), path.join(temp, "boosthub-coop")]) fs.mkdirSync(d, { recursive: true });
  const r = cp.spawnSync(process.execPath, [path.join(root, "installer", "uninstall.js"), "--root", root, ...args], {
    encoding: "utf8",
    // no keyboard: the empty device RL Career Hub's runtime has in a console window
    ...(keyboard ? { input: input || "" } : { stdio: /** @type {any} */ (["ignore", "pipe", "pipe"]) }),
    windowsHide: true,
    timeout: 120000,
    // BH_BAKKESMOD: a BakkesMod folder of the test's own, so a run can never touch the player's real plugin
    env: { ...process.env, TEMP: temp, TMP: temp, BH_DOCUMENTS: docs, BH_DESKTOP: path.join(T, "Desktop"), BH_LAYERS: "HKCU:\\Software\\BoostHubTest-not-there\\Layers", BH_BAKKESMOD: path.join(T, "bakkesmod"), BOOSTHUB_LANG: "en", NODE_TEST_CONTEXT: "" },
  });
  return { code: r.status, out: String(r.stdout || "") + String(r.stderr || ""), temp, docs };
}

test("uninstall.js: keep the saves: a copy in Documents (no caches), then the install folder goes", { skip: process.platform !== "win32" }, () => {
  const T = tmp("run");
  try {
    const root = fakeInstall(T);
    const r = runUninstall(T, root, ["--keep-saves"]);
    assert.equal(r.code, 0, r.out);
    assert.equal(fs.existsSync(root), false, r.out);
    const backups = fs.readdirSync(r.docs);
    assert.equal(backups.length, 1);
    assert.match(backups[0], /^RLC BoostHub backup \d{4}-\d\d-\d\d \d\d-\d\d$/);
    const b = path.join(r.docs, backups[0]);
    assert.equal(fs.readFileSync(path.join(b, "data", "saves", "career.json"), "utf8"), '{"a":1}');
    assert.equal(fs.existsSync(path.join(b, "data", "Cache")), false, "no caches");
    assert.ok(fs.existsSync(path.join(b, "plugins", "mine", "plugin.json")), "the player's own plugins");
    assert.match(fs.readFileSync(path.join(b, "README.txt"), "utf8"), /Install\.bat --import "/);
    assert.equal(fs.existsSync(path.join(r.temp, "boosthub-coop")), false, "our folders in %TEMP% go");
    assert.match(r.out, /Saves kept in/);
    assert.match(r.out, /Done: RLC BoostHub is removed/);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test("uninstall.js: delete everything, cancel, a wrong answer, a folder that is no install", { skip: process.platform !== "win32" }, () => {
  const T = tmp("run2");
  try {
    let root = fakeInstall(T);
    // asked on the console: a wrong answer asks again, 3 cancels and nothing is touched
    let r = runUninstall(T, root, [], "x\n3\n");
    assert.equal(r.code, 4, r.out);
    assert.equal((r.out.match(/Press 1, 2 or 3/g) || []).length, 2, "asked again after a wrong answer");
    assert.match(r.out, /Cancelled: nothing was removed/);
    assert.ok(fs.existsSync(path.join(root, "data", "saves", "career.json")));
    // no answer at all: nothing goes, and it says so instead of "Cancelled"
    r = runUninstall(T, root, [], "");
    assert.equal(r.code, 4, r.out);
    assert.match(r.out, /No answer came: nothing was removed.*"Uninstall BoostHub"/);
    assert.ok(fs.existsSync(root));
    // 2: everything goes, no copy
    r = runUninstall(T, root, [], "2\n");
    assert.equal(r.code, 0, r.out);
    assert.equal(fs.existsSync(root), false);
    assert.deepEqual(fs.readdirSync(r.docs), [], "no copy");
    // a folder that is not an install: refused, nothing removed
    const notMine = path.join(T, "Some folder");
    fs.mkdirSync(path.join(notMine, "core"), { recursive: true });
    fs.writeFileSync(path.join(notMine, "keep.txt"), "x");
    fs.mkdirSync(path.join(notMine, "installer"), { recursive: true });
    for (const f of fs.readdirSync(path.join(ROOT, "installer"))) fs.copyFileSync(path.join(ROOT, "installer", f), path.join(notMine, "installer", f));
    r = runUninstall(T, notMine, ["--delete-saves"]);
    assert.equal(r.code, 2, r.out);
    assert.match(r.out, /install\.json is missing/);
    assert.ok(fs.existsSync(path.join(notMine, "keep.txt")));
    // a source checkout is never removed, even with an install.json
    root = fakeInstall(path.join(T, "checkout"));
    fs.mkdirSync(path.join(root, ".git"));
    r = runUninstall(T, root, ["--delete-saves"]);
    assert.equal(r.code, 2, r.out);
    assert.ok(fs.existsSync(path.join(root, "data", "saves", "career.json")));
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test("uninstall.js: without a keyboard it shows the question and leaves the answer to uninstall.cmd (Gash: cancelled at once)", { skip: process.platform !== "win32" }, () => {
  const T = tmp("run3");
  try {
    const root = fakeInstall(T);
    let r = runUninstall(T, root, [], "", false);
    assert.equal(r.code, 5, r.out);
    assert.match(r.out, /3 = cancel\s+Press 1, 2 or 3:/);
    assert.doesNotMatch(r.out, /Cancelled|No answer/);
    for (const [answer, says] of [["3", /Cancelled/], ["none", /No answer came/], ["7", /No answer came/]]) {
      r = runUninstall(T, root, ["--answer", String(answer)], "", false);
      assert.equal(r.code, 4, r.out);
      assert.match(r.out, /** @type {RegExp} */ (says));
      assert.doesNotMatch(r.out, /This removes|Press 1/, "not shown twice");
      assert.ok(fs.existsSync(path.join(root, "data", "saves", "career.json")));
    }
    r = runUninstall(T, root, ["--answer", "1"], "", false);
    assert.equal(r.code, 0, r.out);
    assert.equal(fs.existsSync(root), false);
    assert.equal(fs.readdirSync(r.docs).length, 1, "1 keeps a copy");
    // the window's script takes the key and hands it on
    const cmd = fs.readFileSync(path.join(ROOT, "installer/uninstall.cmd"), "utf8");
    assert.match(cmd, /if "%BH_RC%"=="5" \(\s+"%SystemRoot%\\System32\\choice\.exe" \/c 123 \/n/);
    assert.match(cmd, /--answer %BH_ANSWER% %\*/);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------------------------------------ BakkesMod, the button

test("bm install: the uninstall's 'all' takes the plugin's whole data folder, nothing of BakkesMod's", () => {
  const install = require("../core/plugins/car-presets/bm-install.js");
  const T = tmp("bm");
  try {
    const bm = path.join(T, "bakkesmod");
    for (const d of [["plugins"], ["cfg"], ["data", "rlcareercore", "board"], ["data", "other"]]) fs.mkdirSync(path.join(bm, ...d), { recursive: true });
    fs.writeFileSync(path.join(bm, "plugins", install.DLL), "dll");
    fs.writeFileSync(path.join(bm, "plugins", "Other.dll"), "other");
    fs.writeFileSync(path.join(bm, "cfg", "plugins.cfg"), "plugin load other\r\nplugin load rlcareercore\r\n");
    fs.writeFileSync(path.join(bm, "data", "rlcareercore", "items.json"), "{}");
    fs.writeFileSync(path.join(bm, "data", "other", "x"), "x");
    assert.equal(install.uninstall({ bmDir: bm, running: true, all: true }).ok, false, "never while Rocket League runs");
    const r = install.uninstall({ bmDir: bm, running: false, all: true });
    assert.equal(r.ok, true);
    assert.equal(fs.existsSync(path.join(bm, "data", "rlcareercore")), false);
    assert.equal(fs.existsSync(path.join(bm, "plugins", install.DLL)), false);
    assert.ok(fs.existsSync(path.join(bm, "plugins", "Other.dll")));
    assert.ok(fs.existsSync(path.join(bm, "data", "other", "x")));
    assert.equal(fs.readFileSync(path.join(bm, "cfg", "plugins.cfg"), "utf8"), "plugin load other\r\n");
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test("setup: the uninstall button asks in the window, then starts it; without an install it says so", () => {
  const { uninstall } = require("../core/plugins/setup/main.js");
  const make = () => {
    const actions = {};
    const pushed = [];
    const logs = [];
    return {
      actions,
      pushed,
      logs,
      ctx: {
        actions: { register: (name, fn) => (actions[name] = fn) },
        ui: { push: (name, p) => pushed.push([name, p]) },
        log: { info: (m) => logs.push(m), warn: (m) => logs.push("warn " + m) },
      },
    };
  };
  // no install (a test, a developer checkout): the button only says so
  let m = make();
  uninstall(m.ctx, null);
  assert.ok(m.actions.uninstall().toast, "a toast instead of the dialog");
  assert.deepEqual(m.pushed, []);
  assert.throws(() => m.actions.uninstallNow({ saves: "keep" }));
  // an install: the launcher is checked once, the button opens the window's dialog, the answer starts it
  m = make();
  const started = [];
  let launcher = 0;
  uninstall(m.ctx, { ensureLauncher: () => (launcher++, true), start: (s) => started.push(s) });
  assert.equal(launcher, 1);
  assert.ok(m.logs.some((l) => l.includes("launcher written")));
  assert.equal(m.actions.uninstall(), null);
  assert.deepEqual(m.pushed, [["uninstall", {}]]);
  assert.throws(() => m.actions.uninstallNow({ saves: "maybe" }));
  assert.throws(() => m.actions.uninstallNow(null));
  assert.deepEqual(started, [], "nothing starts without a clear answer");
  assert.deepEqual(m.actions.uninstallNow({ saves: "delete" }), { ok: true });
  assert.deepEqual(started, ["delete"]);
  // a launcher that cannot be written is a log line, never an error at the start
  m = make();
  uninstall(m.ctx, { ensureLauncher: () => { throw new Error("read-only"); }, start: () => {} });
  assert.ok(m.logs.some((l) => l.startsWith("warn") && l.includes("read-only")));
  // the settings page has the button, with the plugin's action
  const manifest = JSON.parse(read("core/plugins/setup/plugin.json"));
  const s = manifest.settings.find((x) => x.key === "uninstall");
  assert.equal(s.type, "action");
  assert.equal(s.action, "uninstall");
});
