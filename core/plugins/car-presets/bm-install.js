"use strict";

/**
 * Car presets: puts BoostHub's own BakkesMod plugin (RLCareerCore.dll) into BakkesMod, and takes it out.
 *
 *   install:   plugins\RLCareerCore.dll (copied when missing or different) + "plugin load rlcareercore" in
 *              cfg\plugins.cfg (added once). BakkesMod loads it at the next start of Rocket League.
 *   uninstall: the DLL and exactly that line go again, and the plugin's pictures (data\rlcareercore\thumbs); with
 *              `all` (BoostHub's own uninstall) the plugin's whole data folder (data\rlcareercore) goes.
 *
 * install/uninstall only while Rocket League is closed (BakkesMod holds the DLL and rewrites its cfg while it runs):
 * the caller says so with `running`. hotSwap updates it while the game runs (BakkesMod unloads it first). Idempotent: running it again changes nothing. Every step is reported, for the log.
 * No game access here: tested against a folder of its own.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DLL = "RLCareerCore.dll";
const NAME = "rlcareercore";
const LINE = "plugin load " + NAME;
const LINE_RE = /^\s*plugin\s+load\s+rlcareercore\s*$/i;

/** a file's hash, read again only when the file changed: the state is asked for several times a second, also in a match */
const hashes = new Map();
function sha1(file) {
  const st = fs.statSync(file);
  const mark = `${st.size} ${st.mtimeMs} ${st.ctimeMs}`;
  const had = hashes.get(file);
  if (had && had.mark === mark) return had.hash;
  const hash = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex");
  hashes.set(file, { mark, hash });
  return hash;
}
const exists = (p) => {
  try {
    fs.statSync(p);
    return true;
  } catch (e) {
    return false;
  }
};

function files(bmDir) {
  return {
    plugins: path.join(bmDir, "plugins"),
    dll: path.join(bmDir, "plugins", DLL),
    cfg: path.join(bmDir, "cfg", "plugins.cfg"),
    data: path.join(bmDir, "data", NAME),
    thumbs: path.join(bmDir, "data", NAME, "thumbs"),
    thumbsRaw: path.join(bmDir, "data", NAME, "thumbs-raw"),
  };
}

/** what is there now: { bm, dll, line, same } (same: the installed DLL is the one we ship) */
function state({ bmDir, dll }) {
  if (!bmDir || !exists(path.join(bmDir, "plugins"))) return { bm: false, dll: false, line: false, same: false };
  const f = files(bmDir);
  const has = exists(f.dll);
  let line = false;
  try {
    line = fs.readFileSync(f.cfg, "utf8").split(/\r?\n/).some((l) => LINE_RE.test(l));
  } catch (e) {
    line = false;
  }
  let same = false;
  try {
    same = has && !!dll && exists(dll) && sha1(dll) === sha1(f.dll);
  } catch (e) {
    same = false;
  }
  return { bm: true, dll: has, line, same };
}

/**
 * @param {{ bmDir: string, dll: string, running: boolean|null }} o
 *   running: is Rocket League running (null: unknown, treated as running)
 * @returns {{ ok: boolean, changed: boolean, actions: string[], why?: string }}
 */
function install({ bmDir, dll, running }) {
  if (running !== false) return { ok: false, changed: false, actions: [], why: running === null ? "it is not known whether Rocket League runs" : "Rocket League runs" };
  if (!bmDir || !exists(path.join(bmDir, "plugins"))) return { ok: false, changed: false, actions: [], why: "BakkesMod was not found" };
  if (!dll || !exists(dll)) return { ok: false, changed: false, actions: [], why: "the plugin file is missing (" + DLL + ")" };
  const f = files(bmDir);
  const actions = [];
  const st = state({ bmDir, dll });
  if (!st.same) {
    const tmp = f.dll + ".new";
    fs.copyFileSync(dll, tmp);
    fs.renameSync(tmp, f.dll);
    actions.push((st.dll ? "updated " : "copied ") + f.dll);
  }
  if (!st.line) {
    let text = "";
    try {
      text = fs.readFileSync(f.cfg, "utf8");
    } catch (e) {
      text = "";
    }
    const eol = /\r\n/.test(text) ? "\r\n" : "\n";
    const sep = text && !/\r?\n$/.test(text) ? eol : "";
    fs.mkdirSync(path.dirname(f.cfg), { recursive: true });
    fs.writeFileSync(f.cfg, text + sep + LINE + eol, "utf8");
    actions.push(`added "${LINE}" to ${f.cfg}`);
  }
  return { ok: true, changed: actions.length > 0, actions };
}

/**
 * Rocket League runs and keeps running (Keep RL Open): put the new DLL in without a restart. BakkesMod unloads the
 * plugin ("plugin unload", its console over RCON, which allows "plugin"), which frees the file; the new DLL goes in,
 * BakkesMod loads it again. The way BakkesMod's own plugin template updates a plugin while the game runs.
 * A file that stays locked: the old DLL is loaded again, nothing is lost. Also the first install while RL runs.
 *
 * @param {{ bmDir: string, dll: string, send: (cmds: string[]) => Promise<any>, sleep?: (ms: number) => Promise<void>, tries?: number }} o
 * @returns {Promise<{ ok: boolean, changed: boolean, actions: string[], why?: string }>}
 */
async function hotSwap({ bmDir, dll, send, sleep, tries }) {
  const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  if (!bmDir || !exists(path.join(bmDir, "plugins"))) return { ok: false, changed: false, actions: [], why: "BakkesMod was not found" };
  if (!dll || !exists(dll)) return { ok: false, changed: false, actions: [], why: "the plugin file is missing (" + DLL + ")" };
  const f = files(bmDir);
  const st = state({ bmDir, dll });
  const actions = [];
  if (st.same && st.line) return { ok: true, changed: false, actions };
  const bmCmd = async (cmd) => {
    await send(["rcon_refresh_allowed", cmd]);
    actions.push(`BakkesMod: ${cmd}`);
  };
  // no console (BakkesMod not in the game): the DLL is not loaded either, the copy goes through as it is
  let reached = true;
  try {
    if (st.dll && !st.same) await bmCmd("plugin unload " + NAME);
  } catch (e) {
    reached = false;
  }
  let copied = st.same;
  let last = null;
  for (let i = 0; !copied && i < (reached ? tries || 20 : 2); i++) {
    await wait(i ? 250 : 400);
    try {
      const tmp = f.dll + ".new";
      fs.copyFileSync(dll, tmp);
      fs.renameSync(tmp, f.dll);
      copied = true;
      actions.push((st.dll ? "updated " : "copied ") + f.dll + " while Rocket League runs");
    } catch (e) {
      last = e;
    }
  }
  try {
    fs.rmSync(f.dll + ".new", { force: true });
  } catch (e) {
    /* nothing left over */
  }
  if (!st.line) {
    // BakkesMod writes plugins.cfg itself with what it has loaded; the line also goes in for the next start
    try {
      const text = fs.readFileSync(f.cfg, "utf8");
      const eol = /\r\n/.test(text) ? "\r\n" : "\n";
      fs.writeFileSync(f.cfg, text + (text && !/\r?\n$/.test(text) ? eol : "") + LINE + eol, "utf8");
    } catch (e) {
      fs.mkdirSync(path.dirname(f.cfg), { recursive: true });
      fs.writeFileSync(f.cfg, LINE + "\n", "utf8");
    }
    actions.push(`added "${LINE}" to ${f.cfg}`);
  }
  // load it again: the new one, or (the file stayed locked) the old one, so the game never stays without it
  try {
    if (exists(f.dll)) await bmCmd("plugin load " + NAME);
  } catch (e) {
    // no console: BakkesMod loads it when it comes into the game
    if (copied) actions.push("BakkesMod loads it when it is in the game");
    else return { ok: false, changed: false, actions, why: "BakkesMod's console was not reached (" + ((e && (e.code || e.message)) || e) + ")" };
  }
  if (!copied) return { ok: false, changed: false, actions, why: "the DLL stayed locked (" + ((last && (last.code || last.message)) || "unknown") + "): the old one runs on" };
  return { ok: true, changed: true, actions };
}

/** @param {{ bmDir: string, running: boolean|null, all?: boolean }} o */
function uninstall({ bmDir, running, all = false }) {
  if (running !== false) return { ok: false, changed: false, actions: [], why: running === null ? "it is not known whether Rocket League runs" : "Rocket League runs" };
  if (!bmDir || !exists(path.join(bmDir, "plugins"))) return { ok: true, changed: false, actions: [] };
  const f = files(bmDir);
  const actions = [];
  try {
    const text = fs.readFileSync(f.cfg, "utf8");
    const lines = text.split(/(\r?\n)/);
    // keep every line but ours (with its line break)
    let out = "";
    let removed = 0;
    for (let i = 0; i < lines.length; i += 2) {
      const l = lines[i];
      const br = lines[i + 1] || "";
      if (LINE_RE.test(l)) removed++;
      else out += l + br;
    }
    if (removed) {
      fs.writeFileSync(f.cfg, out, "utf8");
      actions.push(`removed "${LINE}" from ${f.cfg}`);
    }
  } catch (e) {
    /* no plugins.cfg: nothing of ours in it */
  }
  if (exists(f.dll)) {
    fs.rmSync(f.dll, { force: true });
    actions.push("deleted " + f.dll);
  }
  if (all && exists(f.data)) {
    fs.rmSync(f.data, { recursive: true, force: true });
    actions.push("deleted " + f.data);
  } else {
    if (exists(f.thumbs)) {
      fs.rmSync(f.thumbs, { recursive: true, force: true });
      actions.push("deleted the pictures in " + f.thumbs);
    }
    // pictures the game read that were not made PNGs yet
    if (exists(f.thumbsRaw)) fs.rmSync(f.thumbsRaw, { recursive: true, force: true });
  }
  return { ok: true, changed: actions.length > 0, actions };
}

module.exports = { DLL, NAME, LINE, files, state, install, hotSwap, uninstall };
