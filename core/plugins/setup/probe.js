"use strict";

/**
 * Setup wizard: collects the facts checks.js judges. Everything about the game is asked from the game itself
 * at run time (its main.js: machine, bakkesSetup, rlbotAvailable, ...); nothing of it is copied here. Each part
 * that is missing (another game version) leaves its fact unknown instead of failing.
 *
 * `env` holds the few things that touch the PC (files, a port, netstat), so tests can give their own.
 */

const fs = require("fs");
const path = require("path");

/** the game's main.js, read through ctx.game.get; every value may be missing */
function hubApi(ctx) {
  const get = (name) => {
    try {
      return ctx.game.get("main", name);
    } catch (e) {
      return undefined;
    }
  };
  const fn = (name) => {
    const f = get(name);
    return typeof f === "function" ? f : null;
  };
  return { get, fn };
}

/** does RL Career+ (another mod) load its BakkesMod plugin at every start: its line in plugins.cfg and its DLL */
function careerPlusLoads(env, bmDir) {
  if (!bmDir || typeof env.readText !== "function") return false;
  if (env.size(path.join(bmDir, "plugins", "rlcareerplus.dll")) <= 0) return false;
  return /^[ \t]*plugin[ \t]+load[ \t]+rlcareerplus[ \t]*\r?$/im.test(env.readText(path.join(bmDir, "cfg", "plugins.cfg")));
}

/** the default env: the real PC */
function defaultEnv() {
  return {
    exists: (p) => {
      try {
        fs.statSync(p);
        return true;
      } catch (e) {
        return false;
      }
    },
    /** bytes of a file, or -1 when it is not there */
    size: (p) => {
      try {
        return fs.statSync(p).size;
      } catch (e) {
        return -1;
      }
    },
    readJson: (p) => {
      try {
        return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, ""));
      } catch (e) {
        return null;
      }
    },
    readText: (p) => {
      try {
        return fs.readFileSync(p, "utf8");
      } catch (e) {
        return "";
      }
    },
    /** the *.json files of a folder */
    countJson: (dir) => {
      try {
        return fs.readdirSync(dir).filter((f) => /\.json$/i.test(f)).length;
      } catch (e) {
        return 0;
      }
    },
    resourcesPath: process.resourcesPath || null,
    /** "free" | "busy" | "unknown": can we listen on 127.0.0.1:port? (only asked while Rocket League is closed) */
    portState: (port) =>
      new Promise((resolve) => {
        let done = false;
        const end = (v) => {
          if (done) return;
          done = true;
          resolve(v);
        };
        try {
          const srv = require("net").createServer();
          srv.once("error", (e) => end(e && e.code === "EADDRINUSE" ? "busy" : e && e.code === "EACCES" ? "busy" : "unknown"));
          srv.listen({ port, host: "127.0.0.1", exclusive: true }, () => srv.close(() => end("free")));
          setTimeout(() => end("unknown"), 3000).unref();
        } catch (e) {
          end("unknown");
        }
      }),
    /** the program listening on a TCP port (e.g. "RocketLeague.exe"), or null */
    portOwner: (port) =>
      new Promise((resolve) => {
        if (process.platform !== "win32") return resolve(null);
        const cp = require("child_process");
        cp.execFile("netstat", ["-ano", "-p", "TCP"], { windowsHide: true, timeout: 4000 }, (err, out) => {
          if (err) return resolve(null);
          const pid = listeningPid(String(out || ""), port);
          if (!pid) return resolve(null);
          cp.execFile("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"], { windowsHide: true, timeout: 4000 }, (err2, out2) => {
            const m = !err2 && /^"([^"]+)"/m.exec(String(out2 || ""));
            resolve(m ? m[1] : `PID ${pid}`);
          });
        });
      }),
    /**
     * the command line of the running RocketLeague.exe, or null (not running, not Windows, not readable). Only read:
     * it tells whether the game was started without its anti-cheat (-noeac), the one way BakkesMod gets in. Never
     * under node --test (tests give their own env).
     */
    rlCommandLine: () =>
      new Promise((resolve) => {
        if (process.platform !== "win32" || process.env.NODE_TEST_CONTEXT) return resolve(null);
        const ps = "(Get-CimInstance Win32_Process -Filter \"Name='RocketLeague.exe'\" | Select-Object -First 1).CommandLine";
        require("child_process").execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { windowsHide: true, timeout: 8000 }, (err, out) => {
          const line = String(out || "").trim();
          resolve(err || !line ? null : line);
        });
      }),
    /** RLC_SETUP_VERIFY_MS: how long after a repair we look again whether the DLL stayed (the tests set 0) */
    verifyMs: () => {
      const v = Number(process.env.RLC_SETUP_VERIFY_MS);
      return Number.isFinite(v) && v >= 0 ? v : 1500;
    },
  };
}

/** the PID listening on a local TCP port, from `netstat -ano` output @param {string} text @param {number} port */
function listeningPid(text, port) {
  for (const line of text.split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    // TCP  127.0.0.1:9002  0.0.0.0:0  LISTENING  1234   (the state word is translated on some Windows)
    if (cols.length < 5 || !/^TCP$/i.test(cols[0])) continue;
    const local = cols[1];
    if (!local.endsWith(":" + port)) continue;
    if (!/^(0\.0\.0\.0|127\.0\.0\.1|\[::\]|\[::1\]):/.test(local)) continue;
    if (cols[2] !== "0.0.0.0:0" && cols[2] !== "[::]:0") continue;
    const pid = Number(cols[cols.length - 1]);
    if (pid > 0) return pid;
  }
  return 0;
}

/** true / false / null: is a program running (the game's own check, through PowerShell) */
async function running(hub, exe) {
  const fn = hub.fn("isProcessRunning");
  if (!fn) return null;
  try {
    const r = await fn(exe, { unknownOnError: true });
    return r === true ? true : r === false ? false : null;
  } catch (e) {
    return null;
  }
}

/**
 * true / false / null: was the running Rocket League started without its anti-cheat (-noeac on its command line)?
 * Since April 2026 Rocket League runs Easy Anti-Cheat; BakkesMod only gets into a game started without it.
 */
async function noEac(env) {
  if (!env || typeof env.rlCommandLine !== "function") return null;
  try {
    const line = await env.rlCommandLine();
    return typeof line === "string" && line ? /(^|\s)-noeac(\s|$)/i.test(line) : null;
  } catch (e) {
    return null;
  }
}

/** where BoostHub is installed (the folder with install.json), or null */
function installRoot(env, userData) {
  const tries = [env.resourcesPath ? path.resolve(env.resourcesPath, "..", "..") : null, userData ? path.dirname(userData) : null].filter(Boolean);
  for (const dir of tries) if (env.exists(path.join(dir, "install.json"))) return dir;
  return null;
}

/**
 * Everything checks.js needs.
 * @param {any} ctx the plugin's ctx
 * @param {any} env defaultEnv() or a test's own
 * @param {{ refresh?: boolean, plugins?: any[]|null, restartNeeded?: boolean, placed?: any }} [opts]
 *   refresh: let the game look for Rocket League and BakkesMod again first ("Check again")
 *   placed: { hub, own } what we put in place before (from ctx.data), for the antivirus check
 */
async function collect(ctx, env, opts = {}) {
  const hub = hubApi(ctx);
  if (opts.refresh) {
    const refresh = hub.fn("refreshMachine");
    if (refresh) {
      try {
        refresh();
      } catch (e) {
        ctx.log.warn("refreshMachine failed:", e);
      }
    }
  }
  const machine = hub.get("machine");
  const paths = hub.get("paths");
  const bakkesSetup = hub.get("bakkesSetup");
  const facts = {
    hub: !!(machine && typeof machine === "object"),
    rlRunning: await running(hub, "RocketLeague.exe"),
    rlNoEac: null,
    rl: null,
    bm: { dir: null, exe: null, version: null, supportedBuilds: [], running: null },
    hubPart: null,
    ownPart: null,
    careerPlus: false,
    carPresets: null,
    bots: null,
    rcon: { port: 9002, state: "unknown", owner: null, injected: null },
    quarantine: { hub: false, own: false, rcon: false },
    saves: { root: null, install: null, dir: null, count: 0 },
    plugins: Array.isArray(opts.plugins) ? opts.plugins : null,
    restartNeeded: !!opts.restartNeeded,
    updates: opts.updates && typeof opts.updates === "object" ? { auto: !!opts.updates.auto, betas: opts.updates.betas !== false, dev: !!opts.updates.dev } : null,
  };

  // Rocket League and BakkesMod, as the game found them
  if (machine && machine.rl) {
    const rl = machine.rl;
    facts.rl = { platform: rl.platform || null, dir: rl.dir || null, exe: rl.exe || null, buildId: rl.buildId || null, updatePending: !!rl.updatePending, manual: !!rl.manual };
  }
  if (machine) {
    facts.bm.dir = typeof machine.bmDir === "string" && machine.bmDir ? machine.bmDir : null;
    facts.bm.exe = typeof machine.bmExe === "string" && machine.bmExe ? machine.bmExe : null;
  }
  const discover = hub.get("discover");
  if (facts.bm.dir && discover && typeof discover.bakkesModSupport === "function") {
    try {
      const sup = discover.bakkesModSupport() || {};
      facts.bm.version = sup.version || null;
      facts.bm.supportedBuilds = supportedFor(facts.bm.dir, facts.rl && facts.rl.platform, sup.supportedBuilds);
    } catch (e) {
      /* an older game: no version check */
    }
  }
  if (facts.bm.dir) facts.bm.running = await running(hub, "BakkesMod.exe");

  // the game's own part in BakkesMod (its checker, read only)
  if (facts.bm.dir && bakkesSetup && typeof bakkesSetup.inspect === "function") {
    try {
      const pluginDll = paths && paths.pluginDll;
      const r = bakkesSetup.inspect(facts.bm.dir, pluginDll);
      facts.hubPart = { installed: !!(r && r.installed), checks: (r && r.checks) || {}, shipped: pluginDll ? env.exists(pluginDll) : null };
    } catch (e) {
      ctx.log.warn("BakkesMod inspect failed:", e);
    }
  }

  // BoostHub's own BakkesMod plugin (car-presets owns it)
  const own = ctx.services.get("bm-plugin");
  if (own && typeof own.state === "function") {
    try {
      facts.ownPart = own.state();
    } catch (e) {
      ctx.log.warn("bm-plugin state failed:", e);
    }
  }
  if (facts.plugins) {
    const cp = facts.plugins.find((p) => p && p.id === "car-presets");
    facts.carPresets = !cp ? null : !cp.enabled ? "off" : cp.status === "active" ? "active" : "pending";
  }

  // bots
  const bots = hub.fn("rlbotAvailable");
  if (bots) {
    try {
      facts.bots = !!bots();
    } catch (e) {
      facts.bots = null;
    }
  }

  // the remote control: port, who holds it, is BakkesMod in the game
  const readRcon = hub.fn("readRconConfig");
  if (readRcon) {
    try {
      const cfg = readRcon();
      if (cfg && Number.isInteger(cfg.port)) facts.rcon.port = cfg.port;
    } catch (e) {
      /* the default port */
    }
  }
  const port = facts.rcon.port;
  if (facts.rlRunning === false) {
    // nothing of ours may hold it now: busy means another program
    facts.rcon.state = await env.portState(port);
    if (facts.rcon.state === "busy") facts.rcon.owner = await env.portOwner(port);
  } else if (facts.rlRunning === true) {
    const owner = await env.portOwner(port);
    facts.rcon.owner = owner;
    facts.rcon.state = !owner ? "silent" : /^rocketleague\.exe$/i.test(owner) ? "listening" : "busy";
    facts.rlNoEac = await noEac(env);
    const inGame = hub.fn("bakkesInGame");
    if (inGame) {
      try {
        const r = await inGame();
        facts.rcon.injected = r === true ? true : r === false ? false : null;
      } catch (e) {
        facts.rcon.injected = null;
      }
    }
  }

  facts.careerPlus = careerPlusLoads(env, facts.bm.dir);

  // the antivirus: a DLL that was in place is gone or empty
  if (facts.bm.dir) {
    const dir = path.join(facts.bm.dir, "plugins");
    const gone = (file) => env.size(path.join(dir, file)) <= 0;
    const placed = opts.placed || {};
    facts.quarantine.hub = !!placed.hub && gone("rlcareermode.dll");
    facts.quarantine.own = !!placed.own && gone("RLCareerCore.dll");
    // an empty file is never what an installer leaves
    if (env.size(path.join(dir, "rlcareermode.dll")) === 0) facts.quarantine.hub = true;
    if (env.size(path.join(dir, "RLCareerCore.dll")) === 0) facts.quarantine.own = true;
    if (env.size(path.join(dir, "rconplugin.dll")) === 0) facts.quarantine.rcon = true;
  }

  // saves: where this install's careers are and where they came from
  const app = hub.get("app");
  let userData = null;
  try {
    userData = app && typeof app.getPath === "function" ? app.getPath("userData") : null;
  } catch (e) {
    userData = null;
  }
  const root = installRoot(env, userData);
  facts.saves.root = root;
  facts.saves.install = root ? env.readJson(path.join(root, "install.json")) : null;
  if (userData) {
    facts.saves.dir = path.join(userData, "saves");
    facts.saves.count = env.countJson(facts.saves.dir);
  }
  return facts;
}

/**
 * The Rocket League builds BakkesMod supports, for the platform at hand: BakkesMod's updaterinfo.txt keeps Steam's
 * build numbers ("buildids") and Epic's versions ("egsbuildids", like "++Prime+Update61-CL-537469-pchotfix1")
 * apart; the game reads only Steam's, so an Epic build never matched. An Epic version counts as supported when its
 * CL number is one BakkesMod lists (a hotfix suffix aside).
 * @param {string|null} bmDir @param {string|null} platform @param {any} fallback the game's list (Steam's)
 */
function supportedFor(bmDir, platform, fallback) {
  const list = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean);
  let info = null;
  try {
    info = bmDir ? JSON.parse(require("fs").readFileSync(require("path").join(bmDir, "updaterinfo.txt"), "utf8")) : null;
  } catch (e) {
    info = null;
  }
  // no file of BakkesMod's to read: the game's own list as it is
  if (!info) return Array.isArray(fallback) ? fallback.map(String) : [];
  const g = info.gameinfo || {};
  if (platform === "epic") {
    const egs = list(g.egsbuildids);
    // "...-CL-537469-pchotfix1" stands for CL 537469 too
    return egs.flatMap((b) => [b, b.replace(/-pchotfix\d*$/i, "")]);
  }
  const steam = list(g.buildids);
  return steam.length ? steam : Array.isArray(fallback) ? fallback.map(String) : [];
}

module.exports = { supportedFor, hubApi, defaultEnv, collect, running, listeningPid, installRoot, noEac, careerPlusLoads };
