// @ts-check
"use strict";

/**
 * BoostHub installer. One command, no questions, safe to run again at any time (it is also the repair and
 * update tool):
 *
 *   1. finds RL Career Hub (uninstall entries, install.json, usual folders on every drive, running hub),
 *   2. waits until RL Career Hub (and BoostHub) is closed,
 *   3. copies the game to <root>\game (only when the game version changed) and adds the core's two lines;
 *      a hub another mod changed is built from an untouched backup when there is one,
 *   4. puts the core in <root>\core (a copy, or a link to the repository with --dev),
 *   5. on the first install, brings over the newest saves (from RLC Hub Addon Manager or the normal game),
 *   6. sets up our BakkesMod plugin when BakkesMod is there and Rocket League is closed (else the hub does it later),
 *   7. makes the desktop shortcut and the launchers (start, repair, uninstall: uninstall.js) and, with --relaunch,
 *      starts the game.
 *
 * The normal RL Career Hub is never changed. Install.bat (installer\run.cmd) starts this with the hub's own
 * runtime and passes --relaunch; the decisions are in lib.js, the texts in messages.js.
 *
 * Options:
 *   --dev                  link <root>\core to this repository's core (changes apply after a game restart)
 *   --root <dir>           install folder (default: an install that is there, else Documents\RL Career Core, or
 *                          %LOCALAPPDATA%\RLC BoostHub when Documents is in OneDrive: lib.pickRoot)
 *   --hub <dir>            folder that contains "RL Career Hub.exe" (default: found by itself)
 *   --import <dir>|none    where to take saves from on the first install (default: newest found)
 *   --reimport             take the saves again (the current ones are backed up first)
 *   --no-shortcuts         do not create shortcuts
 *   --wait-pid <pid>       wait for that process to end first (used by the in-game updater; no other waiting then)
 *   --relaunch             start the game when done
 *   --no-start             do not start the game, even with --relaunch
 */

const path = require("path");
const os = require("os");
const cp = require("child_process");
const asar = require("./asar");
const { patchArchive, gameVersion, modState } = require("./patch");
const lib = require("./lib");
const { message } = require("./messages");

const fs = asar.fs; // original-fs inside Electron: .asar files are plain files here
const REPO = path.resolve(__dirname, "..");
/** the name people see: messages, shortcut, launcher files */
const APP_NAME = "RLC BoostHub";
/** where RL Career Hub comes from, for the "not found" messages */
const HUB_URL = "https://github.com/Elekid123/RLCareerHub-releases";
/** launcher files of earlier versions, made under older names: removed once the new ones are written */
const OLD_NAMES = ["RL Career Core", "BoostHub"].filter((n) => n !== APP_NAME);

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args["wait-pid"]) waitForExit(Number(args["wait-pid"]));
  say(T("title", { app: APP_NAME }));

  const picked = args.root && args.root !== true ? null : lib.pickRoot({ documents: documentsDir(), localAppData: process.env.LOCALAPPDATA || "", env: process.env, exists: (p) => fs.existsSync(p) });
  const root = path.resolve(picked ? picked.root : String(args.root));
  logTo(path.join(root, "logs"));
  logLine(`installer ${process.argv.slice(2).join(" ")} from ${REPO}${picked ? ` (folder: ${picked.why})` : ""}`);
  if (picked && picked.why === "onedrive") say(T("rootOneDrive", { app: APP_NAME, root }));
  const hub = findHub(args.hub, root);
  // the in-game updater has already waited for the game (--wait-pid); it runs without a window, so never wait here
  if (!args["wait-pid"]) waitForHubClosed();

  const hubAsar = path.join(hub, "resources", "app.asar");
  const hubArchive = asar.readArchive(hubAsar);
  const hubVersion = gameVersion(hubArchive);
  const gameDir = path.join(root, "game");
  // --hub pointing at BoostHub's own copy: it would be copied onto itself
  if (lib.samePath(hub, gameDir)) fail(T("hubGivenBad", { dir: hub }));
  const copyAsar = path.join(gameDir, "resources", "app.asar");
  const cleanCopy = copyAsar + ".original";
  say(T("hubFound", { version: hubVersion, hub }));
  const source = modState(hubArchive) === "clean" ? hubAsar : cleanBackup(hub, hubVersion, cleanCopy);

  const dataDir = path.join(root, "data");
  fs.mkdirSync(root, { recursive: true });
  for (const d of ["plugins", "logs"]) fs.mkdirSync(path.join(root, d), { recursive: true });

  // 1. the game copy
  const copyVersion = fs.existsSync(cleanCopy) ? gameVersion(asar.readArchive(cleanCopy)) : null;
  if (copyVersion !== hubVersion) {
    say(copyVersion ? T("copyUpdate", { from: copyVersion, to: hubVersion }) : T("copyFirst"));
    copyGame(hub, gameDir);
    if (!lib.samePath(source, cleanCopy)) fs.copyFileSync(source, cleanCopy);
  }
  say(T("patching", { app: APP_NAME }));
  patchArchive(cleanCopy, copyAsar);

  // 2. the core (and the installer, for in-game updates and the repair launcher)
  const mode = args.dev ? "dev" : "release";
  if (lib.samePath(REPO, root)) {
    // started from the install folder itself (the repair launcher, the in-game updater): the core is already here,
    // and copying a folder onto itself would delete it
    say(T("placedSelf", { app: APP_NAME }));
  } else {
    placeFolder(path.join(REPO, "core"), path.join(root, "core"), args.dev);
    placeFolder(path.join(REPO, "installer"), path.join(root, "installer"), args.dev);
    // the update logs (changelog plugin): the release ZIP has them in core\, a checkout one level up
    if (!args.dev) for (const doc of ["CHANGELOG.md", "FEATURES.md"]) {
      const from = path.join(REPO, doc);
      if (!fs.existsSync(path.join(root, "core", doc)) && fs.existsSync(from)) fs.copyFileSync(from, path.join(root, "core", doc));
    }
    say(mode === "dev" ? T("placedDev", { app: APP_NAME }) : T("placed", { app: APP_NAME }));
  }

  // 3. saves (a failure here never stops the install: the launcher, the shortcut and install.json still come)
  const savesDir = path.join(dataDir, "saves");
  step("saves", () => {
  if (args.reimport && fs.existsSync(savesDir)) {
    const backup = path.join(root, "backups", `saves-${stamp()}`);
    copyTree(savesDir, backup);
    fs.rmSync(savesDir, { recursive: true, force: true });
    say(T("savesBackup", { dir: backup }));
  }
  if (!fs.existsSync(savesDir)) {
    const from = args.import === "none" ? null : args.import && args.import !== true ? path.resolve(args.import) : newestDataDir();
    if (from && fs.existsSync(path.join(from, "saves"))) {
      say(T("savesImport", { dir: from }));
      // The saves first: they are small and what matters. The community bots are 2 GB in 35,000 files, and without a
      // word about them the window looked as if it hung (testers closed it and began again and again).
      copyTree(from, dataDir, (rel) => lib.skipData(rel) || lib.isBots(rel));
      startBots(from, dataDir);
    } else {
      fs.mkdirSync(dataDir, { recursive: true });
      say(T("savesNone"));
    }
  } else {
    say(T("savesKept"));
  }
  });

  // the community bots: also the rest of them, when the window was closed in the middle of it the last time
  try {
    copyBots(dataDir);
  } catch (e) {
    say(T("botsLater", { why: String((e && /** @type {any} */ (e).message) || e) }));
    logLine(`stack (bots): ${(e && /** @type {any} */ (e).stack) || e}`);
  }

  // every built-in plugin on for a data folder BoostHub has never run with (a player's own choices are never changed)
  step("plugins", () => enableAllPlugins(root, dataDir));

  // 4. BakkesMod: never a reason to fail
  // install.json first: an install whose last steps did not run is still an installed BoostHub (updates work)
  step("install.json", () => writeInstallInfo(root, hub, hubVersion, mode));

  try {
    setupBakkesMod(root, dataDir);
  } catch (e) {
    say(T("bmLater", { why: String((e && /** @type {any} */ (e).message) || e) }));
    logLine(`stack (bakkesmod): ${(e && /** @type {any} */ (e).stack) || e}`);
  }

  // 5. launcher and shortcuts
  const exe = path.join(gameDir, lib.HUB_EXE);
  const launchArgs = `--user-data-dir="${dataDir}"`;
  // Started from a console, the game keeps that window open and prints its log into it (a tester took a log line
  // for an error). Through the folder's shortcut Explorer starts it, with no console; without one, as before.
  fs.writeFileSync(
    path.join(root, `Start ${APP_NAME}.bat`),
    `@echo off\r\nif exist "%~dp0${APP_NAME}.lnk" (\r\n  explorer.exe "%~dp0${APP_NAME}.lnk"\r\n) else (\r\n  start "" "%~dp0game\\RL Career Hub.exe" --user-data-dir="%~dp0data"\r\n)\r\n`
  );
  // the same flow as Install.bat (finds the hub by itself, waits for it to close, starts the game), for this folder
  fs.writeFileSync(
    path.join(root, `Repair or update ${APP_NAME}.bat`),
    `@echo off\r\nrem Repairs this ${APP_NAME} install and takes over a new RL Career Hub version. Saves, settings and plugins stay.\r\n` +
      `"%~dp0installer\\run.cmd" --root "%~dp0." %*\r\n`
  );
  // the uninstall: asks first (keep the saves, delete everything, cancel), then removes all of this (lib.uninstallLauncher)
  fs.writeFileSync(path.join(root, `Uninstall ${APP_NAME}.bat`), lib.uninstallLauncher(APP_NAME));
  if (!args["no-shortcuts"]) {
    const icon = fs.existsSync(path.join(root, "core", "assets", "boosthub.ico")) ? path.join(root, "core", "assets", "boosthub.ico") : exe;
    const ok = shortcut(path.join(desktopDir(), `${APP_NAME}.lnk`), exe, launchArgs, gameDir, icon) && shortcut(path.join(root, `${APP_NAME}.lnk`), exe, launchArgs, gameDir, icon);
    say(ok ? T("shortcutOk") : T("shortcutFail", { app: APP_NAME }));
    // the plain game's "RL Career Hub" shortcut on the desktop starts BoostHub (desktop.ps1; BoostHub keeps it so at
    // every start, and its setting in Settings → Setup turns it off again)
    if (ok && desktopUpkeep(root, hub, "on").some((c) => c.startsWith("boosthub:"))) say(T("desktopHub", { app: APP_NAME }));
    // the old name's shortcuts (ours, made by earlier versions): only once the new ones are there
    if (ok) for (const old of OLD_NAMES) for (const f of [path.join(desktopDir(), `${old}.lnk`), path.join(root, `${old}.lnk`)]) removeOldFile(f);
  }
  // the old name's launcher files in the install folder (the new ones were just written above)
  for (const old of OLD_NAMES) for (const f of [`Start ${old}.bat`, `Repair or update ${old}.bat`, `Uninstall ${old}.bat`]) removeOldFile(path.join(root, f));

  const coreVersion = writeInstallInfo(root, hub, hubVersion, mode);
  say("");
  say(T("done", { app: APP_NAME, core: coreVersion, game: hubVersion, root }));
  say(T("howToStart", { app: APP_NAME }));

  if (args.relaunch && !args["no-start"]) {
    say(T("starting", { app: APP_NAME }));
    try {
      // the game must not inherit ELECTRON_RUN_AS_NODE (this installer runs with it): it would start as plain Node
      cp.spawn(exe, [`--user-data-dir=${dataDir}`], { detached: true, stdio: "ignore", cwd: gameDir, env: /** @type {any} */ (lib.gameEnv(process.env)) }).unref();
    } catch (e) {
      say(T("startFailed", { app: APP_NAME, why: String((e && /** @type {any} */ (e).message) || e) }));
    }
  }
}

// ------------------------------------------------------------------ finding things

/**
 * @param {string|true|undefined} given --hub
 * @param {string} root the install folder (its install.json knows the hub of the last install)
 */
function findHub(given, root) {
  if (given && given !== true) {
    const dir = path.resolve(given);
    if (!isHubDir(dir)) fail(T("hubGivenBad", { dir }));
    return dir;
  }
  const sys = probe();
  const candidates = lib.hubCandidates({
    registry: sys.uninstall,
    installed: readJson(path.join(root, "install.json")).hubDir || null,
    env: process.env,
    drives: sys.drives,
    processes: sys.processes,
    execPath: process.execPath,
    documents: documentsDir(),
  });
  const ownCopy = path.join(root, "game");
  const hub = lib.pickHub(candidates, isHubDir, (d) => lib.samePath(d, ownCopy) || lib.isOwnGameCopy(d, (f) => fs.existsSync(f)));
  if (!hub) fail(T("hubNotFound", { url: HUB_URL }));
  return /** @type {string} */ (hub);
}

/** @param {string} dir */
function isHubDir(dir) {
  return isFile(path.join(dir, lib.HUB_EXE)) && isFile(path.join(dir, "resources", "app.asar"));
}

/** @param {string} file */
function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch (e) {
    return false;
  }
}

/** @param {string} dir */
function listDir(dir) {
  try {
    return fs.readdirSync(dir);
  } catch (e) {
    return [];
  }
}

/**
 * The hub another mod changed: an untouched archive of the same version, from that mod's backup, the Addon
 * Manager's folder or BoostHub's own earlier copy. None: a clear message.
 * @param {string} hub @param {string} version @param {string} ownCopy
 */
function cleanBackup(hub, version, ownCopy) {
  const amRoot = path.join(documentsDir(), lib.ADDON_MANAGER);
  const addonManager = listDir(amRoot)
    .map((name) => path.join(amRoot, name, "resources"))
    .filter((dir) => !lib.samePath(dir, path.join(hub, "resources")))
    .map((dir) => ({ dir, resources: listDir(dir) }))
    .filter((am) => am.resources.length);
  const files = lib.cleanArchiveCandidates({ hub, hubResources: listDir(path.join(hub, "resources")), addonManager, ownCopy: isFile(ownCopy) ? ownCopy : null });
  const found = [];
  for (const file of files) {
    if (!isFile(file)) continue;
    try {
      const a = asar.readArchive(file);
      found.push({ file, state: modState(a), version: gameVersion(a) });
    } catch (e) {
      /* not an archive */
    }
  }
  const pick = lib.pickCleanArchive(found, version);
  if (!pick) fail(T("foreignNoClean", { hub, version, url: HUB_URL }));
  say(T("foreignClean", { file: /** @type {any} */ (pick).file }));
  return /** @type {any} */ (pick).file;
}

/**
 * Running processes of a program: their ids, or null when that could not be checked.
 * @param {string} image e.g. "RL Career Hub.exe"
 * @returns {number[]|null}
 */
function runningPids(image) {
  try {
    const out = cp.execFileSync("tasklist.exe", ["/FO", "CSV", "/NH", "/FI", `IMAGENAME eq ${image}`], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    return lib.parseTasklist(out, image);
  } catch (e) {
    return null;
  }
}

/** Wait (without asking anything) until no RL Career Hub runs but this installer, which runs as one. */
function waitForHubClosed() {
  const others = () => (runningPids(lib.HUB_EXE) || []).filter((pid) => pid !== process.pid);
  if (!others().length) return;
  say("");
  say(T("hubRunning"));
  while (others().length) sleep(2000);
  say(T("hubClosed"));
  sleep(1500); // let it let go of its files
}

/**
 * A new install starts with every built-in plugin on, also those that are off by default (lib.firstInstallEnabled).
 * Only when <data>\rlc-core\plugins.json (and its backup) does not exist yet: BoostHub has never run with this data.
 * @param {string} root @param {string} dataDir
 */
function enableAllPlugins(root, dataDir) {
  const file = path.join(dataDir, "rlc-core", "plugins.json");
  if (fs.existsSync(file) || fs.existsSync(file + ".bak")) return;
  const dir = path.join(root, "core", "plugins");
  const manifests = listDir(dir).map((id) => readJson(path.join(dir, id, "plugin.json")));
  const enabled = lib.firstInstallEnabled(manifests);
  if (!Object.keys(enabled).length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ enabled }, null, 2));
  say(T("pluginsOn", { list: Object.keys(enabled).join(", ") }));
}

/**
 * Our BakkesMod plugin (core/plugins/car-presets): put in now when BakkesMod is there and Rocket League is closed.
 * Otherwise the car-presets plugin does it by itself at the game's start (bm.js ensureInstalled), once the hub
 * knows the BakkesMod folder and Rocket League is closed.
 * @param {string} root @param {string} dataDir
 */
function setupBakkesMod(root, dataDir) {
  const coreData = path.join(dataDir, "rlc-core");
  if (!lib.bakkesModWanted(readJson(path.join(coreData, "plugins.json")), readJson(path.join(coreData, "settings.json")))) return say(T("bmOff"));
  const bmDir = lib.pickBakkesModDir(lib.bakkesModCandidates({ registry: probe().bakkesmod, env: process.env }), (d) => {
    try {
      return fs.statSync(path.join(d, "plugins")).isDirectory();
    } catch (e) {
      return false;
    }
  });
  if (!bmDir) return say(T("bmMissing"));
  const pids = runningPids(lib.RL_EXE);
  if (pids === null) return say(T("bmUnknown"));
  if (pids.length) return say(T("bmRlRunning"));
  const presets = path.join(root, "core", "plugins", "car-presets");
  const bmInstall = require(path.join(presets, "bm-install.js"));
  const r = bmInstall.install({ bmDir, dll: path.join(presets, "bakkesmod", bmInstall.DLL), running: false });
  say(r.ok ? (r.changed ? T("bmInstalled") : T("bmCurrent")) : T("bmLater", { why: r.why }));
}

/**
 * What only PowerShell knows, asked once: display language, Documents and Desktop, the uninstall entries of
 * RL Career Hub, running hubs, the fixed drives, BakkesMod's folder. Every part may be missing; nothing here fails.
 * @returns {{ lang: string, documents: string, desktop: string, uninstall: any[], processes: string[], drives: string[], bakkesmod: string }}
 */
function probe() {
  if (probe.cache) return probe.cache;
  const ps = [
    "$ErrorActionPreference='SilentlyContinue'",
    "[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding $false",
    "$u=@()",
    "foreach($k in @('HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*')){foreach($e in @(Get-ItemProperty -Path $k)){if([string]$e.DisplayName -like '*RL Career Hub*'){$u+=@{name=[string]$e.DisplayName;location=[string]$e.InstallLocation;icon=[string]$e.DisplayIcon;uninstall=[string]$e.UninstallString}}}}",
    "$p=@(Get-Process -Name 'RL Career Hub' | ForEach-Object { [string]$_.Path } | Where-Object { $_ })",
    "$bm=[string](Get-ItemProperty -Path 'HKCU:\\Software\\BakkesMod\\AppPath').BakkesModPath",
    // fixed drives only: a network or empty drive could keep the installer waiting
    "$d=@([IO.DriveInfo]::GetDrives() | Where-Object { [string]$_.DriveType -eq 'Fixed' -and $_.IsReady } | ForEach-Object { [string]$_.Name })",
    "ConvertTo-Json -Compress -Depth 4 -InputObject @{lang=[string](Get-UICulture).Name;documents=[Environment]::GetFolderPath('MyDocuments');desktop=[Environment]::GetFolderPath('Desktop');uninstall=@($u);processes=@($p);drives=@($d);bakkesmod=$bm}",
  ].join(";");
  let out = {};
  try {
    const text = cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 60000,
    });
    out = JSON.parse(text.replace(/^\uFEFF/, "").trim() || "{}") || {};
  } catch (e) {
    out = {};
  }
  const o = /** @type {any} */ (out);
  const list = (/** @type {any} */ v) => (Array.isArray(v) ? v : v ? [v] : []);
  probe.cache = {
    lang: String(o.lang || ""),
    documents: String(o.documents || ""),
    desktop: String(o.desktop || ""),
    uninstall: list(o.uninstall).filter((e) => e && typeof e === "object"),
    processes: list(o.processes).map(String).filter(Boolean),
    drives: list(o.drives).map(String).filter(Boolean),
    bakkesmod: String(o.bakkesmod || ""),
  };
  return probe.cache;
}
/** @type {ReturnType<typeof probe> | null} */
probe.cache = null;

// ------------------------------------------------------------------ copying

/** Copy the game, without its app archive (that one is written by the patcher). @param {string} from @param {string} to */
function copyGame(from, to) {
  const skip = (/** @type {string} */ rel) => {
    const r = rel.replace(/\\/g, "/").toLowerCase();
    return r === "resources/app.asar" || r.startsWith("resources/app.asar.") || r.startsWith("uninstall ");
  };
  copyTree(from, to, skip, T("copyLabel"));
}

/** The bots still have to be copied from there: kept in a file, so a closed window goes on where it stopped. @param {string} from @param {string} dataDir */
function startBots(from, dataDir) {
  if (!fs.existsSync(path.join(from, "rlbot"))) return;
  fs.mkdirSync(path.join(dataDir, "rlbot"), { recursive: true });
  fs.writeFileSync(path.join(dataDir, "rlbot", lib.BOTS_TODO), JSON.stringify({ from: path.join(from, "rlbot") }));
}

/**
 * Copy the community bots when startBots left a note. What is there already with the same size is not copied again;
 * the "ready" files the game asks for come last, so half a copy never counts as installed bots.
 * @param {string} dataDir
 */
function copyBots(dataDir) {
  const to = path.join(dataDir, "rlbot");
  const note = path.join(to, lib.BOTS_TODO);
  if (!fs.existsSync(note)) return;
  const from = String((readJson(note) || {}).from || "");
  if (from && fs.existsSync(from) && !lib.samePath(from, to)) {
    const files = listFiles(from, lib.skipBots).filter((f) => {
      try {
        return fs.statSync(path.join(to, f.rel)).size !== f.size || lib.isReady(f.rel);
      } catch (e) {
        return true;
      }
    });
    files.sort((a, b) => Number(lib.isReady(a.rel)) - Number(lib.isReady(b.rel)));
    if (files.length) {
      say(T("botsCopy", { mb: Math.round(files.reduce((a, f) => a + f.size, 0) / 1e6), files: files.length }));
      copyFiles(from, to, files, T("botsLabel"), 1);
    }
  }
  fs.rmSync(note, { force: true });
}

/** @param {string} from @param {(rel: string) => boolean} skip @returns {{ rel: string, size: number }[]} */
function listFiles(from, skip) {
  /** @type {{ rel: string, size: number }[]} */
  const files = [];
  (function walk(rel) {
    for (const ent of fs.readdirSync(path.join(from, rel), { withFileTypes: true })) {
      const r = rel ? path.join(rel, ent.name) : ent.name;
      if (skip(r)) continue;
      if (ent.isDirectory()) walk(r);
      else if (ent.isFile()) {
        try {
          files.push({ rel: r, size: fs.statSync(path.join(from, r)).size });
        } catch (e) {
          /* removed meanwhile */
        }
      }
    }
  })("");
  return files;
}

/**
 * @param {string} from @param {string} to
 * @param {(rel: string) => boolean} [skip]
 * @param {string} [label] show progress
 */
function copyTree(from, to, skip = () => false, label) {
  copyFiles(from, to, listFiles(from, skip), label);
}

/** @param {string} from @param {string} to @param {{ rel: string, size: number }[]} files @param {string} [label] show progress @param {number} [every] in steps of so many percent */
function copyFiles(from, to, files, label, every = 10) {
  const total = files.reduce((a, f) => a + f.size, 0) || 1;
  let done = 0;
  let shown = -1;
  for (const f of files) {
    const dest = path.join(to, f.rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    try {
      fs.copyFileSync(path.join(from, f.rel), dest);
    } catch (e) {
      // a running game may remove old backups while we copy: skip files that are gone
      if (/** @type {any} */ (e).code !== "ENOENT") throw e;
    }
    done += f.size;
    const pct = Math.floor(((done / total) * 100) / every) * every;
    if (label && pct !== shown) {
      shown = pct;
      process.stdout.write(`\r  ${label}: ${pct}%   `);
    }
  }
  if (label) process.stdout.write("\n");
}

/**
 * Put a folder of the repository in the install: a copy, or a directory junction in dev mode.
 * An existing link is removed as a link (its target is never touched). Never a folder onto itself.
 * @param {string} src @param {string} dest @param {boolean} link
 */
function placeFolder(src, dest, link) {
  if (lib.samePath(src, dest)) return;
  let st = null;
  try {
    st = fs.lstatSync(dest);
  } catch (e) {
    st = null;
  }
  if (st) {
    if (st.isSymbolicLink()) fs.unlinkSync(dest);
    else fs.rmSync(dest, { recursive: true, force: true });
  }
  if (link) fs.symlinkSync(src, dest, "junction");
  else copyTree(src, dest);
}

/** The data folder whose saves changed most recently (null: none, e.g. RL Career Hub was never played). */
function newestDataDir() {
  const candidates = [
    path.join(documentsDir(), lib.ADDON_MANAGER, "rl-career-hub (AppData)"),
    process.env.APPDATA ? path.join(process.env.APPDATA, "rl-career-hub") : "",
  ].filter((d) => d && fs.existsSync(path.join(d, "saves")));
  let best = null;
  let bestTime = -1;
  for (const d of candidates) {
    let t = 0;
    try {
      t = newestMtime(path.join(d, "saves"));
    } catch (e) {
      t = 0;
    }
    if (t > bestTime) {
      bestTime = t;
      best = d;
    }
  }
  return best;
}

/** @param {string} dir */
function newestMtime(dir) {
  let newest = 0;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isFile() && ent.name.endsWith(".json")) newest = Math.max(newest, fs.statSync(path.join(dir, ent.name)).mtimeMs);
  }
  return newest;
}

/**
 * The desktop's upkeep (installer\desktop.ps1, also run at every BoostHub start by the setup plugin): BoostHub's
 * icon on its shortcuts, the plain game's "RL Career Hub" shortcut starting BoostHub (mode "on") or the plain game
 * again ("off"), or everything of ours taken off the desktop for the uninstall ("remove"). Returns what changed
 * ("boosthub:RL Career Hub.lnk", "plain:...", "removed:...", "icon:...", "runasadmin"); never throws.
 * @param {string} root @param {string} hubDir @param {"on" | "off" | "remove" | ""} mode
 * @returns {string[]}
 */
function desktopUpkeep(root, hubDir, mode) {
  const script = [path.join(root, "installer", "desktop.ps1"), path.join(__dirname, "desktop.ps1")].find((f) => fs.existsSync(f));
  if (!script) return [];
  try {
    const out = cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script], {
      encoding: "utf8",
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 30000,
      env: { ...process.env, BH_ROOT: root, BH_HUBDIR: hubDir || "", BH_MODE: mode },
    });
    const changed = out
      .split(/\r?\n/)
      .filter((l) => l.startsWith("CHANGED="))
      .map((l) => l.slice(8).trim());
    if (changed.length) logLine(`desktop: ${changed.join(", ")}`);
    return changed;
  } catch (e) {
    logLine(`desktop: ${String((e && /** @type {any} */ (e).message) || e)}`);
    return [];
  }
}

/** @param {string} lnk @param {string} target @param {string} args @param {string} cwd @param {string} [icon] the icon file (the target's own without) */
function shortcut(lnk, target, args, cwd, icon) {
  const q = (/** @type {string} */ s) => "'" + s.replace(/'/g, "''") + "'";
  const ps =
    `$s=(New-Object -ComObject WScript.Shell).CreateShortcut(${q(lnk)});$s.TargetPath=${q(target)};` +
    `$s.Arguments=${q(args)};$s.WorkingDirectory=${q(cwd)};$s.IconLocation=${q((icon || target) + ",0")};$s.Description=${q(APP_NAME)};$s.Save()`;
  try {
    // a PowerShell an antivirus holds up must not hold the install: 30 s, then the launcher file is the way in
    cp.execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", ps], { stdio: "ignore", windowsHide: true, timeout: 30000 });
    return true;
  } catch (e) {
    return false;
  }
}

/** install.json: what the hub's updater and the System page read; returns the core's version */
function writeInstallInfo(root, hub, hubVersion, mode) {
  // a damaged core\package.json (zero bytes after a PC went off during an update) must not stop the install: the
  // version then comes from the ZIP's own copy, else "unknown" (the updater puts the right one in place)
  let coreVersion = "unknown";
  for (const f of [path.join(root, "core", "package.json"), path.join(__dirname, "..", "core", "package.json")]) {
    try {
      const v = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")).version;
      if (v) {
        coreVersion = v;
        break;
      }
    } catch (e) {
      /* the next one */
    }
  }
  const file = path.join(root, "install.json");
  const tmp = file + ".new";
  fs.writeFileSync(tmp, JSON.stringify({ app: APP_NAME, coreVersion, gameVersion: hubVersion, hubDir: hub, mode, repo: mode === "dev" ? REPO : null, installedAt: new Date().toISOString() }, null, 2));
  try {
    const fd = fs.openSync(tmp, "r+");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
  } catch (e) {
    /* written anyway */
  }
  fs.renameSync(tmp, file);
  return coreVersion;
}

/** a launcher file under the old name: gone if it is there, never an error. @param {string} file */
function removeOldFile(file) {
  try {
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
      say(T("oldFileRemoved", { file }));
    }
  } catch (e) {
    /* in use or not ours to remove: it stays */
  }
}

/** @param {string} file */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")) || {};
  } catch (e) {
    return {};
  }
}

/** @param {string} dir */
function existingDir(dir) {
  try {
    return !!dir && fs.statSync(dir).isDirectory();
  } catch (e) {
    return false;
  }
}

function documentsDir() {
  const d = probe().documents;
  return existingDir(d) ? d : path.join(os.homedir(), "Documents");
}

function desktopDir() {
  const d = probe().desktop;
  return existingDir(d) ? d : path.join(os.homedir(), "Desktop");
}

// ------------------------------------------------------------------ small helpers

/** @param {number} ms */
function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** @param {number} pid */
function waitForExit(pid) {
  const until = Date.now() + 60000;
  while (Date.now() < until) {
    try {
      process.kill(pid, 0);
    } catch (e) {
      return;
    }
    sleep(500);
  }
}

/** @param {string[]} argv */
function parseArgs(argv) {
  /** @type {Record<string, any>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) {
      out[key] = next;
      i++;
    } else out[key] = true;
  }
  return out;
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

/** The installer's language: what Install.bat found (BOOSTHUB_LANG), else the Windows display language. */
function lang() {
  if (!lang.value) {
    let tag = process.env.BOOSTHUB_LANG || "";
    if (!tag) {
      tag = probe().lang;
      if (!tag) {
        try {
          tag = Intl.DateTimeFormat().resolvedOptions().locale;
        } catch (e) {
          tag = "en";
        }
      }
    }
    lang.value = lib.pickLang(tag);
  }
  return lang.value;
}
/** @type {string} */
lang.value = "";

/** @param {string} key @param {Record<string, any>} [vars] */
function T(key, vars) {
  return message(lang(), key, vars);
}

/**
 * Everything the window shows also goes into <install>\logs\install.log (the last run, with the time), so a player
 * whose window closed can send it. The folder is known once main() has it (logTo).
 */
const logLines = [];
let logFile = null;
function logTo(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    logFile = path.join(dir, "install.log");
    fs.writeFileSync(logFile, logLines.join("\r\n") + "\r\n");
  } catch (e) {
    logFile = null;
  }
}
function logLine(line) {
  const l = `${new Date().toISOString()} ${line}`;
  logLines.push(l);
  if (!logFile) return;
  try {
    fs.appendFileSync(logFile, l + "\r\n");
  } catch (e) {
    /* the log is a help, never a reason to fail */
  }
}

/** @param {string} msg */
function say(msg) {
  console.log(msg);
  logLine(msg);
}

/** @param {string} msg @returns {never} */
function fail(msg) {
  console.log("");
  console.log(`${T("error")}: ${msg}`);
  logLine(`ERROR: ${msg}`);
  process.exit(1);
}

/** a step that must not stop the install: its error is said (and logged with its stack), the install goes on */
function step(name, run) {
  try {
    return run();
  } catch (e) {
    say(T("stepFailed", { step: name, why: String((e && /** @type {any} */ (e).message) || e) }));
    logLine(`stack (${name}): ${(e && /** @type {any} */ (e).stack) || e}`);
    return undefined;
  }
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    logLine(`stack: ${(e && /** @type {any} */ (e).stack) || e}`);
    fail(String((e && /** @type {any} */ (e).message) || e));
  }
}

module.exports = { parseArgs, newestMtime, probe, runningPids, desktopUpkeep, copyTree, startBots, copyBots, documentsDir, desktopDir, APP_NAME, OLD_NAMES };
