"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const lib = require("../installer/lib");
const { MESSAGES, message } = require("../installer/messages");
const { zipData, releaseName, INSTALL_NEEDS, preflight } = require("../scripts/make-release.js");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ------------------------------------------------------------------------------------------------ language

test("language: German Windows talks German, every other English", () => {
  for (const tag of ["de", "de-CH", "de-DE", "de_AT", "DE-ch"]) assert.equal(lib.pickLang(tag), "de", tag);
  for (const tag of ["en-US", "fr-CH", "it", "", null, undefined, "dev", "deu"]) assert.equal(lib.pickLang(tag), "en", String(tag));
});

test("messages: every one in German and English, filled in, Swiss spelling", () => {
  const vars = { app: "RLC BoostHub", dir: "C:\\x", hub: "C:\\hub", version: "1.0", url: "https://example.org", file: "f", from: "1", to: "2", core: "0.1.0", game: "0.2.0", root: "C:\\r", why: "w", list: "a, b", step: "saves", size: "45 MB", mb: "2400", files: "35000", dest: "C:\\d", data: "C:\\d\\data", dll: "C:\\bm\\x.dll", cfg: "C:\\bm\\cfg" };
  for (const [key, m] of Object.entries(MESSAGES)) {
    for (const lang of ["de", "en"]) {
      assert.ok(m[lang], `${key} ${lang}`);
      const text = message(lang, key, vars);
      assert.equal(typeof text, "string");
      assert.ok(text.length > 0, `${key} ${lang}`);
      assert.ok(!/undefined/.test(text), `${key} ${lang}: ${text}`);
      assert.ok(!/[\u00df\u1e9e]/.test(text), `${key} ${lang} has a sharp s`);
    }
  }
  assert.notEqual(message("de", "hubRunning"), message("en", "hubRunning"));
  assert.equal(message("en", "no-such-key"), "no-such-key");
});

// ------------------------------------------------------------------------------------------------ finding the hub

test("folderOf: folders from uninstall entries", () => {
  assert.equal(lib.folderOf('"C:\\Games\\RL Career Hub\\Uninstall RL Career Hub.exe" /currentuser'), "C:\\Games\\RL Career Hub");
  assert.equal(lib.folderOf("C:\\Users\\Zoë\\AppData\\Local\\Programs\\RL Career Hub\\RL Career Hub.exe,0"), "C:\\Users\\Zoë\\AppData\\Local\\Programs\\RL Career Hub");
  assert.equal(lib.folderOf("D:\\RL Career Hub\\"), "D:\\RL Career Hub");
  assert.equal(lib.folderOf("D:\\Spiele\\my.exe-tools\\RL Career Hub"), "D:\\Spiele\\my.exe-tools\\RL Career Hub");
  assert.equal(lib.folderOf("E:\\RL Career Hub.exe"), "E:\\");
  assert.equal(lib.folderOf(""), "");
  assert.equal(lib.folderOf(null), "");
});

test("hubCandidates: uninstall entries first, own copy and Addon Manager last, no doubles", () => {
  const list = lib.hubCandidates({
    registry: [
      { name: "Some Other Game", location: "C:\\Other" },
      { name: "RL Career Hub 0.2.0-beta.38", location: "", icon: "F:\\Hub\\RL Career Hub.exe,0", uninstall: '"F:\\Hub\\Uninstall RL Career Hub.exe" /currentuser' },
    ],
    installed: "C:\\Users\\a\\AppData\\Local\\Programs\\RL Career Hub",
    env: { LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local", ProgramFiles: "C:\\Program Files" },
    drives: ["C:\\", "D:\\"],
    processes: ["G:\\Weird Place\\RL Career Hub.exe"],
    execPath: "f:\\hub\\RL Career Hub.exe",
    documents: "C:\\Users\\a\\Documents",
  });
  assert.equal(list[0], "F:\\Hub");
  assert.ok(!list.some((d) => d === "C:\\Other"));
  assert.equal(list.filter((d) => d.toLowerCase() === "f:\\hub").length, 1, "execPath is the same folder");
  assert.equal(list[1], "C:\\Users\\a\\AppData\\Local\\Programs\\RL Career Hub");
  assert.ok(list.includes("D:\\Games\\RL Career Hub"));
  assert.ok(list.includes("D:\\Program Files\\RL Career Hub"));
  assert.ok(list.indexOf("G:\\Weird Place") > list.indexOf("D:\\Spiele\\RL Career Hub"));
  assert.equal(list[list.length - 1], "C:\\Users\\a\\Documents\\RLC Hub Addon Manager\\RL Career Hub");
});

test("hubCandidates: plain node (npm run install:dev) is no candidate", () => {
  const list = lib.hubCandidates({ execPath: "C:\\Program Files\\nodejs\\node.exe" });
  assert.deepEqual(list, []);
});

test("pickHub: the first real hub, never BoostHub's own game copy", () => {
  const files = new Set(["C:\\Docs\\RL Career Core\\install.json"]);
  const hubs = new Set(["C:\\Docs\\RL Career Core\\game", "D:\\RL Career Hub"]);
  const skip = (d) => lib.isOwnGameCopy(d, (f) => files.has(f));
  assert.equal(lib.pickHub(["X:\\gone", "C:\\Docs\\RL Career Core\\game", "D:\\RL Career Hub"], (d) => hubs.has(d), skip), "D:\\RL Career Hub");
  assert.equal(lib.pickHub(["X:\\gone"], (d) => hubs.has(d), skip), null);
  assert.equal(lib.isOwnGameCopy("E:\\Games\\game", () => false), false, "a folder called game without install.json next to it");
});

test("samePath: case and trailing backslash do not matter", () => {
  assert.ok(lib.samePath("C:\\Docs\\RL Career Core\\", "c:\\docs\\rl career core"));
  assert.ok(lib.samePath("C:\\Docs\\RL Career Core\\.", "C:\\Docs\\RL Career Core"));
  assert.ok(!lib.samePath("C:\\Docs\\RL Career Core", "C:\\Docs\\RL Career Core\\core"));
  assert.ok(!lib.samePath("", "C:\\"));
});

// ------------------------------------------------------------------------------------------------ a changed hub

test("cleanArchiveCandidates: the mod's backups next to app.asar, then the Addon Manager, then our copy", () => {
  const list = lib.cleanArchiveCandidates({
    hub: "C:\\Hub",
    hubResources: ["app.asar", "app.asar.bak", "App.asar.Original", "app.asar.tmp", "app.asar.mymod", "elevate.exe"],
    addonManager: [{ dir: "C:\\Docs\\RLC Hub Addon Manager\\RL Career Hub\\resources", resources: ["app.asar", "app.asar.original"] }],
    ownCopy: "C:\\Docs\\RL Career Core\\game\\resources\\app.asar.original",
  });
  assert.deepEqual(list, [
    "C:\\Hub\\resources\\App.asar.Original",
    "C:\\Hub\\resources\\app.asar.bak",
    "C:\\Hub\\resources\\app.asar.mymod",
    "C:\\Docs\\RLC Hub Addon Manager\\RL Career Hub\\resources\\app.asar.original",
    "C:\\Docs\\RLC Hub Addon Manager\\RL Career Hub\\resources\\app.asar",
    "C:\\Docs\\RL Career Core\\game\\resources\\app.asar.original",
  ]);
});

test("pickCleanArchive: clean and the hub's version only", () => {
  const found = [
    { file: "a", state: "foreign", version: "0.2.0" },
    { file: "b", state: "clean", version: "0.1.9" },
    { file: "c", state: "core", version: "0.2.0" },
    { file: "d", state: "clean", version: "0.2.0" },
  ];
  assert.equal(lib.pickCleanArchive(found, "0.2.0").file, "d");
  assert.equal(lib.pickCleanArchive(found, "0.3.0"), null);
  assert.equal(lib.pickCleanArchive(found, "?").file, "b");
  assert.equal(lib.pickCleanArchive([], "0.2.0"), null);
});

// ------------------------------------------------------------------------------------------------ processes, BakkesMod, plugins

test("parseTasklist: ids of that program, other lines ignored", () => {
  const text = [
    '"RL Career Hub.exe","1234","Console","1","120.000 K"',
    '"rl career hub.exe","99","Console","1","1 K"',
    '"RocketLeague.exe","555","Console","1","9 K"',
    "INFORMATION: Es werden keine Aufgaben mit den angegebenen Kriterien ausgeführt.",
    "",
  ].join("\r\n");
  assert.deepEqual(lib.parseTasklist(text, "RL Career Hub.exe"), [1234, 99]);
  assert.deepEqual(lib.parseTasklist(text, "RocketLeague.exe"), [555]);
  assert.deepEqual(lib.parseTasklist("INFO: No tasks are running which match the specified criteria.", "RocketLeague.exe"), []);
});

test("BakkesMod: registry first, then the usual folder; only a folder with plugins counts", () => {
  const list = lib.bakkesModCandidates({ registry: "C:\\Users\\a\\AppData\\Roaming\\bakkesmod\\bakkesmod/", env: { APPDATA: "C:\\Users\\a\\AppData\\Roaming" } });
  assert.deepEqual(list, ["C:\\Users\\a\\AppData\\Roaming\\bakkesmod\\bakkesmod"]);
  const two = lib.bakkesModCandidates({ registry: "D:\\BM\\bakkesmod", env: { APPDATA: "C:\\R" } });
  assert.deepEqual(two, ["D:\\BM\\bakkesmod", "C:\\R\\bakkesmod\\bakkesmod"]);
  assert.equal(lib.pickBakkesModDir(two, (d) => d.startsWith("C:")), "C:\\R\\bakkesmod\\bakkesmod");
  assert.equal(lib.pickBakkesModDir(two, () => false), null);
  assert.deepEqual(lib.bakkesModCandidates({}), []);
});

test("BakkesMod: not put in when the player turned it off", () => {
  assert.equal(lib.bakkesModWanted({}, {}), true);
  assert.equal(lib.bakkesModWanted({ enabled: { "car-presets": true } }, { values: { "car-presets": { inGame: true } } }), true);
  assert.equal(lib.bakkesModWanted({ enabled: { "car-presets": false } }, {}), false);
  assert.equal(lib.bakkesModWanted({}, { values: { "car-presets": { inGame: false } } }), false);
});

test("new install: every built-in plugin that is off by default goes on", () => {
  const dir = path.join(ROOT, "core", "plugins");
  const manifests = fs.readdirSync(dir).filter((id) => fs.existsSync(path.join(dir, id, "plugin.json"))).map((id) => JSON.parse(read(`core/plugins/${id}/plugin.json`)));
  const on = lib.firstInstallEnabled(manifests);
  for (const m of manifests) {
    if (m.defaultEnabled === false && !lib.KEEP_OFF.includes(m.id)) assert.equal(on[m.id], true, m.id);
    else assert.equal(on[m.id], undefined, m.id);
  }
  assert.deepEqual(lib.firstInstallEnabled([{ id: "x", defaultEnabled: false }, { id: "y" }, { defaultEnabled: false }, null]), { x: true });
});

test("the game starts without the installer's Node switch", () => {
  const env = lib.gameEnv({ PATH: "p", ELECTRON_RUN_AS_NODE: "1", electron_run_as_node: "1", BOOSTHUB_LANG: "de", BH_HUB: "x", APPDATA: "a" });
  assert.deepEqual(env, { PATH: "p", APPDATA: "a" });
});

// ------------------------------------------------------------------------------------------------ batch files and release

test("install folder: an install that is there stays; a new one leaves OneDrive for AppData, else Documents", () => {
  const W = path.win32;
  const docs = "C:\\Users\\a\\Documents";
  const od = "C:\\Users\\a\\OneDrive\\Dokumente";
  const local = "C:\\Users\\a\\AppData\\Local";
  const has = (...list) => (p) => list.some((x) => lib.samePath(x, p));
  assert.deepEqual(lib.pickRoot({ documents: docs, localAppData: local, env: {}, exists: has() }), { root: W.join(docs, "RL Career Core"), why: "documents" });
  assert.deepEqual(lib.pickRoot({ documents: od, localAppData: local, env: {}, exists: has() }), { root: W.join(local, "RLC BoostHub"), why: "onedrive" });
  // installs made before stay where they are, also in OneDrive (no new install for anyone)
  assert.deepEqual(lib.pickRoot({ documents: od, localAppData: local, env: {}, exists: has(W.join(od, "RL Career Core")) }), { root: W.join(od, "RL Career Core"), why: "existing" });
  assert.deepEqual(lib.pickRoot({ documents: docs, localAppData: local, env: {}, exists: has(W.join(local, "RLC BoostHub", "install.json")) }), { root: W.join(local, "RLC BoostHub"), why: "existing" });
  // OneDrive by the environment, by a folder name ("OneDrive - Firma" too), and not by a look-alike
  assert.equal(lib.inOneDrive("D:\\Sync\\Docs", { OneDrive: "D:\\Sync" }), true);
  assert.equal(lib.inOneDrive("D:\\SyncOther\\Docs", { OneDrive: "D:\\Sync" }), false);
  assert.equal(lib.inOneDrive("C:\\Users\\a\\OneDrive - Firma\\Documents", {}), true);
  assert.equal(lib.inOneDrive("C:\\Users\\a\\OneDriveBackup\\Documents", {}), false);
  assert.equal(lib.inOneDrive(docs, {}), false);
});

test("Install.bat and run.cmd: ASCII, no labels (LF-safe), no questions", () => {
  for (const rel of ["Install.bat", "installer/run.cmd", "installer/find-hub.ps1", "installer/desktop.ps1"]) {
    const text = fs.readFileSync(path.join(ROOT, rel), "latin1");
    assert.ok(!/[^\x00-\x7f]/.test(text), `${rel} is ASCII`);
    if (rel.endsWith(".ps1")) continue;
    const code = text.split(/\r?\n/).filter((l) => !/^\s*rem\b/i.test(l)).join("\n");
    assert.ok(!/^\s*:[a-z]/im.test(code), `${rel} has no labels`);
    assert.ok(!/\bgoto\b|\bcall\s+:/i.test(code), `${rel} has no goto`);
    assert.ok(!/set\s+\/p/i.test(code), `${rel} asks nothing`);
  }
  const run = read("installer/run.cmd");
  assert.ok(run.includes("find-hub.ps1"));
  assert.ok(run.includes("install.js\" --relaunch %*"));
  assert.ok(run.includes("ELECTRON_RUN_AS_NODE=1"));
  assert.ok(/timeout\.exe" \/t \d+/.test(run), "closes by itself when all went well");
  assert.ok(read("Install.bat").includes("installer\\run.cmd"));
  // "Run as administrator" on the hub: taken off for this user, explained when it is for all users
  assert.ok(run.includes('"ADMIN" if "%%B"=="fixed"') && run.includes('"ADMIN" if "%%B"=="all"'));
  assert.ok(read("installer/find-hub.ps1").includes("RUNASADMIN"));
});

test("desktop.ps1: the plain game's desktop shortcut starts BoostHub and back, our icon, another mod's copy untouched", { skip: process.platform !== "win32" }, () => {
  const os = require("os");
  const cp = require("child_process");
  const T = fs.mkdtempSync(path.join(os.tmpdir(), "rlc-desk-"));
  const root = path.join(T, "Install Ü");
  const hub = path.join(T, "Programs", "RL Career Hub");
  const other = path.join(T, "Other", "RL Career Hub");
  const desk = path.join(T, "Desktop");
  for (const d of [path.join(root, "game"), path.join(root, "core", "assets"), hub, other, desk]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(root, "install.json"), "{}");
  for (const d of [path.join(root, "game"), hub, other]) fs.writeFileSync(path.join(d, "RL Career Hub.exe"), "x");
  fs.copyFileSync(path.join(ROOT, "core", "assets", "boosthub.ico"), path.join(root, "core", "assets", "boosthub.ico"));
  const ps = (cmd, env = {}) =>
    cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding $false;" + cmd], { encoding: "utf8", windowsHide: true, env: { ...process.env, ...env } });
  const q = (s) => "'" + s.replace(/'/g, "''") + "'";
  const make = (name, target) => `$s=$sh.CreateShortcut(${q(path.join(desk, name))});$s.TargetPath=${q(target)};$s.IconLocation=${q(target + ",0")};$s.Save();`;
  ps(
    "$sh=New-Object -ComObject WScript.Shell;" +
      make("RL Career Hub.lnk", path.join(hub, "RL Career Hub.exe")) +
      make("Addon copy.lnk", path.join(other, "RL Career Hub.exe")) +
      make("RLC BoostHub.lnk", path.join(root, "game", "RL Career Hub.exe"))
  );
  const look = (name) =>
    JSON.parse(ps(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(path.join(desk, name))});ConvertTo-Json -Compress @{t=$s.TargetPath;a=$s.Arguments;i=$s.IconLocation}`));
  // a registry key that is not there: the test never writes the real compatibility flags
  const env = { BH_ROOT: root, BH_HUBDIR: hub, BH_DESKTOP: desk, BH_LAYERS: "HKCU:\\Software\\BoostHubTest-not-there\\Layers" };
  const run = (mode) => cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(ROOT, "installer", "desktop.ps1")], { encoding: "utf8", windowsHide: true, env: { ...process.env, ...env, BH_MODE: mode } });
  try {
    const out = run("on");
    assert.match(out, /CHANGED=boosthub:RL Career Hub\.lnk/);
    assert.match(out, /CHANGED=icon:RLC BoostHub\.lnk/);
    assert.match(out, /OK=1/);
    const plain = look("RL Career Hub.lnk");
    assert.ok(lib.samePath(plain.t, path.join(root, "game", "RL Career Hub.exe")), plain.t);
    assert.equal(plain.a, `--user-data-dir="${path.join(root, "data")}"`);
    assert.ok(plain.i.toLowerCase().endsWith("boosthub.ico,0"), plain.i);
    assert.ok(look("RLC BoostHub.lnk").i.toLowerCase().endsWith("boosthub.ico,0"));
    assert.ok(lib.samePath(look("Addon copy.lnk").t, path.join(other, "RL Career Hub.exe")), "another mod's copy is left alone");
    assert.doesNotMatch(run("on"), /CHANGED=/, "nothing to do the second time");
    assert.match(run("off"), /CHANGED=plain:RL Career Hub\.lnk/);
    const back = look("RL Career Hub.lnk");
    assert.ok(lib.samePath(back.t, path.join(hub, "RL Career Hub.exe")), back.t);
    assert.equal(back.a, "");
    assert.doesNotMatch(run("off"), /CHANGED=/, "only what we changed goes back");
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
});

test("release: named RLC BoostHub, holds what Install.bat needs, CRLF for batch files", () => {
  assert.equal(releaseName("0.2.0-beta.1"), "RLC-BoostHub-v0.2.0-beta.1");
  for (const rel of INSTALL_NEEDS) assert.ok(fs.existsSync(path.join(ROOT, rel)), rel);
  assert.equal(zipData("x/Install.bat", Buffer.from("a\nb\r\nc\n")).toString(), "a\r\nb\r\nc\r\n");
  assert.equal(zipData("x/installer/find-hub.ps1", Buffer.from("a\n")).toString(), "a\r\n");
  assert.equal(zipData("x/core/a.js", Buffer.from("a\n")).toString(), "a\n");
  const { problems } = preflight({ allowDirtyDll: true });
  assert.ok(!problems.some((p) => /Install\.bat needs|ASCII only/.test(p)), problems.join("; "));
});
