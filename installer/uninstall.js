// @ts-check
"use strict";

/**
 * BoostHub's uninstall. Started by "Uninstall RLC BoostHub.bat" in the install folder or by Settings → Setup →
 * "Uninstall BoostHub", always through installer\uninstall.cmd (copied to %TEMP%, so nothing of the install folder
 * is in use while it goes), with RL Career Hub's own runtime (ELECTRON_RUN_AS_NODE: no Node.js needed).
 *
 *   1. checks that the folder is a BoostHub install it may remove (lib.uninstallRefusal: never a drive, a user folder,
 *      RL Career Hub itself or a source checkout),
 *   2. asks what happens to the BoostHub saves: keep a copy, delete everything, cancel (--keep-saves / --delete-saves
 *      answer it before: the hub's button asks in its own dialog),
 *   3. waits until BoostHub is closed (and Rocket League, while it holds our BakkesMod plugin),
 *   4. keeps the copy (Documents\RLC BoostHub backup <date>\data and \plugins); if that fails, nothing is removed,
 *   5. the desktop: our shortcuts go, the plain "RL Career Hub" icon starts the plain game again (desktop.ps1 remove),
 *   6. our BakkesMod plugin goes (the DLL, its line in plugins.cfg, data\rlcareercore),
 *   7. our folders in %TEMP% go, then the install folder. Links in it (a developer install's core\ and installer\)
 *      are removed as links: what they point to is never touched.
 *
 * Never touched: RL Career Hub, its saves (%APPDATA%\rl-career-hub), Rocket League, BakkesMod, RLBot.
 *
 * The answer: RL Career Hub's runtime has no keyboard in a console window (its input is empty at once, so every
 * uninstall ended as "Cancelled" before a key was pressed). There this file only shows the question and ends with
 * code 5; uninstall.cmd, which owns the window, takes the key and starts this file again with --answer <1|2|3>.
 *
 * Exit codes: 5 the question is on the screen, uninstall.cmd takes the answer, 0 done, 3 done but the game copy is still in use as this runtime (uninstall.cmd removes it once this
 * process has ended), 4 cancelled, 2 refused, 1 an error or files left behind.
 *
 * Options: --root <dir> (default: the folder above this file), --keep-saves, --delete-saves, --answer <1|2|3|none>,
 * --wait-pid <pid>.
 * The tests run it on folders of their own: BH_DOCUMENTS (where the copy goes), BH_DESKTOP and BH_LAYERS (desktop.ps1),
 * TEMP; a test install has no BakkesMod part, so the real BakkesMod is never looked at.
 */

const path = require("path");
const os = require("os");
const cp = require("child_process");
const lib = require("./lib");
const { message } = require("./messages");

/** @type {typeof import("fs")} */
let fs;
try {
  // inside Electron, "original-fs" sees game\resources\app.asar as the plain file it is (and deletes it as one)
  fs = require("original-fs");
} catch (e) {
  fs = require("fs");
}

const APP_NAME = "RLC BoostHub";
/** our folders in %TEMP% (co-op and training write their scratch files there) */
const TEMP_DIRS = ["boosthub-coop", "boosthub-training"];

// ------------------------------------------------------------------ removing (tested on folders of their own)

/**
 * Delete a folder and everything in it, without ever following a link: a symbolic link or a directory junction is
 * removed as the link (what it points to stays). Read-only files are made writable first. What cannot be deleted
 * (in use) is listed, the rest goes on.
 * @param {string} dir @param {{ keep?: string[] }} [o] keep: folders inside that stay (with the folders above them)
 * @returns {{ failed: string[] }}
 */
function removeTree(dir, o = {}) {
  const keep = (o.keep || []).map((k) => path.resolve(k));
  /** @type {string[]} */
  const failed = [];
  /** @param {string} p @returns {boolean} gone */
  const remove = (p) => {
    let st;
    try {
      st = fs.lstatSync(p);
    } catch (e) {
      return true;
    }
    if (keep.some((k) => lib.samePath(k, p))) return false;
    try {
      if (st.isSymbolicLink()) {
        // a junction or a link: only the link (unlink on a file link, rmdir on a folder link or junction)
        try {
          fs.unlinkSync(p);
        } catch (e) {
          fs.rmdirSync(p);
        }
        return true;
      }
      if (st.isDirectory()) {
        let all = true;
        for (const name of fs.readdirSync(p)) if (!remove(path.join(p, name))) all = false;
        if (!all) return false;
        fs.rmdirSync(p);
        return true;
      }
      try {
        fs.unlinkSync(p);
      } catch (e) {
        if (/** @type {any} */ (e).code !== "EPERM" && /** @type {any} */ (e).code !== "EACCES") throw e;
        fs.chmodSync(p, 0o666);
        fs.unlinkSync(p);
      }
      return true;
    } catch (e) {
      failed.push(p);
      return false;
    }
  };
  remove(path.resolve(dir));
  return { failed };
}

/** Bytes of the files a backup of a data folder copies (lib.skipData leaves the caches out). @param {string} dir */
function dataSize(dir) {
  let total = 0;
  (function walk(rel) {
    let ents = [];
    try {
      ents = fs.readdirSync(path.join(dir, rel), { withFileTypes: true });
    } catch (e) {
      return;
    }
    for (const ent of ents) {
      const r = rel ? path.join(rel, ent.name) : ent.name;
      if (lib.skipData(r)) continue;
      if (ent.isDirectory()) walk(r);
      else if (ent.isFile()) {
        try {
          total += fs.statSync(path.join(dir, r)).size;
        } catch (e) {
          /* gone meanwhile */
        }
      }
    }
  })("");
  return total;
}

/** "45 MB", "820 KB" (German: "45 MB" too, with a comma below 10). @param {number} bytes @param {string} lang */
function formatSize(bytes, lang) {
  const units = ["B", "KB", "MB", "GB"];
  let v = Math.max(0, bytes || 0);
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const n = i > 0 && v < 10 ? v.toFixed(1) : String(Math.round(v));
  return `${lang === "de" ? n.replace(".", ",") : n} ${units[i]}`;
}

/**
 * The ids of programs started from inside `dir`, from lines "<pid>|<path>" (PowerShell's Get-Process), this process
 * left out. @param {string} text @param {string} dir @param {number} self
 */
function pidsUnder(text, dir, self) {
  /** @type {number[]} */
  const out = [];
  for (const line of String(text || "").split(/\r?\n/)) {
    const m = /^(\d+)\|(.+)$/.exec(line.trim());
    if (!m) continue;
    const pid = Number(m[1]);
    if (pid !== self && lib.isInside(m[2], dir)) out.push(pid);
  }
  return out;
}

/** The answer to the saves question: "keep" (1), "delete" (2), "cancel" (3), null for anything else. @param {string|null} a */
function parseAnswer(a) {
  const s = String(a == null ? "" : a).trim();
  return s === "1" ? "keep" : s === "2" ? "delete" : s === "3" ? "cancel" : null;
}

// ------------------------------------------------------------------ the run

function main() {
  const args = parseArgs(process.argv.slice(2));
  // the working folder must not be in the install folder: a folder in use cannot be deleted
  try {
    process.chdir(os.tmpdir());
  } catch (e) {
    /* stays where it is */
  }
  const root = path.resolve(args.root && args.root !== true ? String(args.root) : path.join(__dirname, ".."));
  logTo(path.join(os.tmpdir(), "rlc-boosthub-uninstall.log"));
  logLine(`uninstall ${process.argv.slice(2).join(" ")} runtime ${process.execPath}`);
  // started again with the answer: what it is about is on the screen already
  const answered = typeof args.answer === "string";
  if (!answered) {
    say(T("unTitle", { app: APP_NAME }));
    say("");
  }

  const inst = require("./install.js");
  const sys = inst.probe();
  const info = readJson(path.join(root, "install.json"));
  const env = process.env;
  const protectedDirs = [os.homedir(), env.USERPROFILE, sys.documents, sys.desktop, env.APPDATA, env.LOCALAPPDATA, env.ProgramFiles, env["ProgramFiles(x86)"], env.SystemRoot, os.tmpdir()].filter(
    (d) => typeof d === "string" && d
  );
  const why = lib.uninstallRefusal({ root, info, has: (n) => fs.existsSync(path.join(root, n)), protectedDirs: /** @type {string[]} */ (protectedDirs) });
  if (why) return finish(2, T("unRefused", { why, root, app: APP_NAME }));

  if (!answered) {
    say(T("unWhat", { app: APP_NAME, root }));
    say("");
  }

  // the saves: asked here, or answered by the hub's own dialog
  const dataDir = path.join(root, "data");
  // the tests give their own folder (BH_DOCUMENTS), never the real Documents
  const docs = env.BH_DOCUMENTS || inst.documentsDir();
  const dest = path.join(docs, lib.backupFolderName(new Date()));
  /** @type {"keep"|"delete"|"cancel"|null} */
  let choice = args["keep-saves"] ? "keep" : args["delete-saves"] ? "delete" : null;
  if (!choice && answered) {
    choice = parseAnswer(args.answer);
    if (!choice) return finish(4, T("unNoAnswer", { app: APP_NAME }));
  }
  if (!choice) {
    const question = T("unAsk", { size: formatSize(dataSize(dataDir), lang()), dest });
    if (!canRead()) {
      say(question);
      return finish(5, "");
    }
    while (!choice) {
      const answer = ask(question);
      if (answer === null) return finish(4, T("unNoAnswer", { app: APP_NAME }));
      choice = parseAnswer(answer);
    }
  }
  logLine(`saves: ${choice}`);
  if (choice === "cancel") return finish(4, T("unCancelled"));

  // BoostHub closed (the hub's button: its own process first)
  if (args["wait-pid"]) waitForExit(Number(args["wait-pid"]));
  const gameDir = path.join(root, "game");
  const open = () => pidsUnder(processLines(lib.HUB_EXE), gameDir, process.pid);
  if (open().length) {
    say(T("unWaitHub", { app: APP_NAME }));
    while (open().length) sleep(2000);
    say(T("unGoOn"));
    sleep(1500); // let it let go of its files
  }

  // our BakkesMod plugin: only while Rocket League is closed (it holds the DLL)
  // BH_BAKKESMOD: a BakkesMod folder of its own (the tests): never the player's real one from a test run
  const bmDir = env.BH_BAKKESMOD ? (isDir(path.join(env.BH_BAKKESMOD, "plugins")) ? env.BH_BAKKESMOD : null) : lib.pickBakkesModDir(lib.bakkesModCandidates({ registry: sys.bakkesmod, env }), (d) => isDir(path.join(d, "plugins")));
  const bmScript = path.join(root, "core", "plugins", "car-presets", "bm-install.js");
  const bmInstall = bmDir && fs.existsSync(bmScript) ? require(bmScript) : null;
  const bmFiles = bmInstall ? bmInstall.files(bmDir) : null;
  const bmThere = !!bmInstall && (() => {
    const s = bmInstall.state({ bmDir, dll: null });
    return s.dll || s.line || fs.existsSync(bmFiles.data);
  })();
  if (bmThere) {
    const rl = () => inst.runningPids(lib.RL_EXE) || [];
    if (rl().length) {
      say(T("unWaitRl"));
      while (rl().length) sleep(2000);
      say(T("unGoOn"));
      sleep(1500);
    }
  }

  // the copy of the saves first: if it fails, nothing has been removed yet
  if (choice === "keep") {
    try {
      fs.mkdirSync(dest, { recursive: true });
      if (isDir(dataDir)) inst.copyTree(dataDir, path.join(dest, "data"), lib.skipData, T("unBackupLabel"));
      const plugins = path.join(root, "plugins");
      if (isDir(plugins) && fs.readdirSync(plugins).length) inst.copyTree(plugins, path.join(dest, "plugins"));
      fs.writeFileSync(path.join(dest, "README.txt"), backupReadme(dest).join("\r\n") + "\r\n");
    } catch (e) {
      removeTree(dest);
      return finish(1, T("unBackupFailed", { why: errText(e), data: dataDir }));
    }
    say(T("unBackupDone", { dir: dest, data: path.join(dest, "data") }));
  }

  // the desktop: before the folder goes (desktop.ps1 checks the shortcuts against our copy of the game)
  const changed = inst.desktopUpkeep(root, typeof info.hubDir === "string" ? info.hubDir : "", "remove");
  if (changed.length) say(T("unDesktop", { list: changed.join(", ") }));

  if (bmThere) {
    try {
      const r = bmInstall.uninstall({ bmDir, running: false, all: true });
      if (r.ok) {
        for (const a of r.actions) logLine(`bakkesmod: ${a}`);
        say(T("unBm"));
      } else say(T("unBmFailed", { why: r.why, dll: bmFiles.dll, cfg: bmFiles.cfg }));
    } catch (e) {
      say(T("unBmFailed", { why: errText(e), dll: bmFiles.dll, cfg: bmFiles.cfg }));
    }
  }

  for (const d of TEMP_DIRS) removeTree(path.join(os.tmpdir(), d));

  // the folder; the game copy stays when this very runtime runs from it (uninstall.cmd removes it afterwards)
  say(T("unRemoving", { root }));
  const fromCopy = lib.isInside(process.execPath, gameDir);
  const { failed } = removeTree(root, { keep: fromCopy ? [gameDir] : [] });
  for (const f of failed) logLine(`left: ${f}`);
  say("");
  if (failed.length) return finish(1, T("unLeft", { list: failed.slice(0, 5).join(", ") + (failed.length > 5 ? ", ..." : ""), root }));
  say(T("unDone", { app: APP_NAME }));
  say(T("unAgain"));
  return finish(fromCopy ? 3 : 0, "");
}

/** what the backup folder's README.txt says (both languages: it may be opened on another PC) @param {string} dest */
function backupReadme(dest) {
  const data = path.join(dest, "data");
  return [
    `${APP_NAME}: your saves and settings, kept by the uninstall on ${new Date().toISOString().slice(0, 10)}.`,
    `To take them into a new install, start it like this (in the unpacked download folder):`,
    `  Install.bat --import "${data}"`,
    `Your own plugins (if any) are in "plugins": put them into the new install's plugins folder.`,
    ``,
    `${APP_NAME}: deine Spielstände und Einstellungen, gesichert bei der Deinstallation.`,
    `Für eine neue Installation so starten (im entpackten Download-Ordner):`,
    `  Install.bat --import "${data}"`,
    `Deine eigenen Plugins (falls vorhanden) liegen in "plugins": in den Plugin-Ordner der neuen Installation legen.`,
  ];
}

// ------------------------------------------------------------------ helpers

/** what was typed beyond the line ask() took (several lines can come in one read) */
let typed = "";

/** can an answer be read here: a real terminal, a pipe or a file; not the empty device a program without a keyboard gets */
function canRead() {
  if (require("tty").isatty(0)) return true;
  try {
    return !fs.fstatSync(0).isCharacterDevice();
  } catch (e) {
    return false;
  }
}

/** Ask on the console, one line; null when there is no answer to read (no console, end of input). @param {string} prompt */
function ask(prompt) {
  process.stdout.write(prompt);
  const buf = Buffer.alloc(256);
  let ended = false;
  while (!typed.includes("\n") && !ended) {
    let n = 0;
    try {
      n = fs.readSync(0, buf, 0, buf.length, null);
    } catch (e) {
      const code = /** @type {any} */ (e).code;
      if (code === "EAGAIN") {
        sleep(50);
        continue;
      }
      ended = true;
      break;
    }
    if (n <= 0) ended = true;
    else typed += buf.toString("utf8", 0, n);
  }
  process.stdout.write("\n");
  const cut = typed.indexOf("\n");
  const line = cut >= 0 ? typed.slice(0, cut) : typed;
  typed = cut >= 0 ? typed.slice(cut + 1) : "";
  return cut < 0 && !line.trim() ? null : line.trim();
}

/** "<pid>|<path>" of each running program with that file name. @param {string} image e.g. "RL Career Hub.exe" */
function processLines(image) {
  const name = image.replace(/\.exe$/i, "").replace(/'/g, "''");
  try {
    return cp.execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding $false;Get-Process -Name '${name}' -ErrorAction SilentlyContinue | ForEach-Object { [string]$_.Id + '|' + [string]$_.Path }`],
      { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"], timeout: 30000 }
    );
  } catch (e) {
    return "";
  }
}

/** @param {string} dir */
function isDir(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch (e) {
    return false;
  }
}

/** @param {string} file @returns {any} */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")) || null;
  } catch (e) {
    return null;
  }
}

/** @param {any} e */
function errText(e) {
  return String((e && e.message) || e);
}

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

function lang() {
  return lib.pickLang(process.env.BOOSTHUB_LANG || "en");
}

/** @param {string} key @param {Record<string, any>} [vars] */
function T(key, vars) {
  return message(lang(), key, vars);
}

/** the window's lines also go to %TEMP%\rlc-boosthub-uninstall.log (the install's own logs folder is going) */
/** @type {string|null} */
let logFile = null;
/** @param {string} file */
function logTo(file) {
  try {
    fs.writeFileSync(file, "");
    logFile = file;
  } catch (e) {
    logFile = null;
  }
}
/** @param {string} line */
function logLine(line) {
  if (!logFile) return;
  try {
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${line}\r\n`);
  } catch (e) {
    /* the log is a help, never a reason to fail */
  }
}

/** @param {string} msg */
function say(msg) {
  console.log(msg);
  logLine(msg);
}

/** @param {number} code @param {string} msg */
function finish(code, msg) {
  if (msg) say(msg);
  logLine(`exit ${code}`);
  process.exitCode = code;
  return code;
}

if (require.main === module) {
  try {
    main();
  } catch (e) {
    logLine(`stack: ${(e && /** @type {any} */ (e).stack) || e}`);
    finish(1, `${T("error")}: ${errText(e)}`);
  }
}

module.exports = { removeTree, dataSize, formatSize, pidsUnder, parseAnswer, parseArgs, backupReadme };
