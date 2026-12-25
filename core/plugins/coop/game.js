// @ts-check
"use strict";

/**
 * Rocket League for co-op, the hub's own way (as the training plugin starts it): with the game closed, its anti-cheat
 * check and its own opening of the game at the menu (Epic's sign-in copy and Steam handled, BakkesMod and our plugin
 * started, RLBot's link on), so our BakkesMod plugin can host or join and, on the host, RLBot can bring the bots.
 *
 * A Rocket League the user started by hand runs with Easy Anti-Cheat: no BakkesMod, no plugin. Then we say so and
 * close nothing ourselves; the user closes it and the hub opens it again the right way.
 *
 * Never under node --test: there it answers "test" and starts nothing (a test once closed the user's game).
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");

const PLUGIN_WAIT_MS = 120 * 1000;
/** open, but our plugin says nothing: it is silent while Rocket League loads an arena (the menu loads one after every
 *  match). Only after this long it counts as a game without our plugin */
const QUIET_MS = 30 * 1000;
const BOTS_TIMEOUT_MS = 4 * 60 * 1000;

const testRun = () => !!process.env.NODE_TEST_CONTEXT;

function makeGame({ ctx, log, bm }) {
  const mainGet = (name) => {
    try {
      return ctx.game.get("main", name);
    } catch (e) {
      return null;
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** did this hub open the game (RLBot's link is on in it) */
  let openedByUs = false;

  function running(exe) {
    return new Promise((resolve) => {
      if (process.platform !== "win32" || testRun()) return resolve(false);
      execFile("tasklist", ["/FI", `IMAGENAME eq ${exe}`, "/FO", "CSV", "/NH"], { windowsHide: true, timeout: 5000 }, (err, out) =>
        resolve(err ? null : String(out || "").toLowerCase().includes(`"${exe.toLowerCase()}"`))
      );
    });
  }

  /**
   * Was the running Rocket League started for RLBot (the hub's own way: "-rlbot" on its command line)? Then a hub
   * that was restarted keeps using it: no new start of the game. null when it cannot be told.
   */
  function startedForRlbot() {
    return new Promise((resolve) => {
      if (process.platform !== "win32" || testRun()) return resolve(null);
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-Command", "(Get-CimInstance Win32_Process -Filter \"name='RocketLeague.exe'\" | Select-Object -First 1).CommandLine"],
        { windowsHide: true, timeout: 8000 },
        (err, out) => resolve(err ? null : /(^|\s)-rlbot(\s|$)/i.test(String(out || "")))
      );
    });
  }

  function resources() {
    const res = typeof process.resourcesPath === "string" && process.resourcesPath ? process.resourcesPath : null;
    const machine = mainGet("machine");
    const py = machine && machine.python && machine.python.exe && fs.existsSync(machine.python.exe) ? machine.python.exe : res ? path.join(res, "python", "python.exe") : null;
    const rlbot = res ? path.join(res, "rlbot") : null;
    return {
      python: py && fs.existsSync(py) ? py : null,
      rlbotDir: rlbot && fs.existsSync(path.join(rlbot, "start_match.py")) ? rlbot : null,
      server: rlbot && fs.existsSync(path.join(rlbot, "core", "RLBotServer.exe")) ? path.join(rlbot, "core", "RLBotServer.exe") : null,
      steam: !(machine && machine.rl && machine.rl.platform === "epic"),
    };
  }

  const pluginStatus = () => {
    const b = bm();
    try {
      return b && typeof b.status === "function" ? b.status() : { alive: false, where: "none" };
    } catch (e) {
      return { alive: false, where: "none" };
    }
  };

  async function waitPlugin(ms, cancelled) {
    const until = Date.now() + ms;
    while (Date.now() < until) {
      if (cancelled()) return false;
      if (pluginStatus().alive) return true;
      await sleep(1000);
    }
    return false;
  }

  /**
   * Rocket League at its menu with our plugin answering. role "host" also needs RLBot's link in it (the bots).
   * say(msg) reports the steps; cancelled() stops waiting. Resolves { ok, why } with why one of:
   * test, rlbot (no RLBot in the game install), normal (started by hand, with anti-cheat), plugin (our BakkesMod
   * plugin is not there or off), anticheat, open (the game did not open), cancelled.
   */
  async function prepare(role, say, cancelled = () => false) {
    if (testRun()) return { ok: false, why: "test" };
    const b = bm();
    if (!b) return { ok: false, why: "plugin" };
    const r = resources();
    if (role === "host" && (!r.python || !r.rlbotDir || !r.server)) return { ok: false, why: "rlbot" };
    const rl = await running("RocketLeague.exe");
    if (rl) {
      // open already: fine when our plugin answers in it, and for the host when RLBot can reach it
      if (!pluginStatus().alive && !(await waitPlugin(QUIET_MS, cancelled))) return { ok: false, why: cancelled() ? "cancelled" : "normal" };
      // the host's bots need RLBot's link in the game: opened by this hub, or started with "-rlbot" (the hub's way,
      // also before a hub restart), or RLBot's server running with it; never a new start of a game that is fine
      if (role === "host" && !openedByUs && (await running("RLBotServer.exe")) === false && !(await startedForRlbot())) return { ok: false, why: "normal" };
      return { ok: true };
    }
    // closed: the hub opens it the right way
    try {
      if (typeof b.installNow === "function") await b.installNow();
    } catch (e) {
      log.warn("co-op: plugin install: " + (e && e.message));
    }
    const st = typeof b.state === "function" ? b.state() : null;
    if (st && (!st.enabled || !st.dll)) return { ok: false, why: "plugin" };
    const ac = mainGet("anticheatClear");
    if (typeof ac === "function") {
      const res = await ac((msg) => say(msg), () => cancelled());
      if (cancelled()) return { ok: false, why: "cancelled" };
      if (res && res.ok === false && !res.aborted) return { ok: false, why: "anticheat" };
    }
    const open = mainGet("openGameInMenu");
    if (typeof open !== "function") return { ok: false, why: "open" };
    const opened = await open(() => !cancelled(), { steam: r.steam, say, plugin: true });
    if (cancelled()) return { ok: false, why: "cancelled" };
    if (!opened) return { ok: false, why: "open" };
    openedByUs = true;
    if (!(await waitPlugin(PLUGIN_WAIT_MS, cancelled))) return { ok: false, why: cancelled() ? "cancelled" : "plugin" };
    return { ok: true };
  }

  /**
   * The host's bots into the running LAN match (RLBot's ContinueAndSpawn, rlbot/coop_bots.py with the hub's Python
   * and RLBot). cars: the game's own bot entries (botCarFor). Resolves { ok, why }.
   */
  function spawnBots(cars, tag, map) {
    if (testRun()) return Promise.resolve({ ok: false, why: "test" });
    const r = resources();
    if (!r.python || !r.rlbotDir || !r.server) return Promise.resolve({ ok: false, why: "rlbot" });
    const dir = path.join(os.tmpdir(), "boosthub-coop");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `bots-${tag}.json`);
    // map: the lobby's (the script prefers the one RLBot reports it found the game on)
    fs.writeFileSync(file, JSON.stringify({ rlbotDir: r.rlbotDir, serverPath: r.server.replace(/\\/g, "/"), cars, map: map || "Stadium_P" }, null, 1), "utf8");
    const envFn = mainGet("rlbotEnv");
    let env = process.env;
    try {
      if (typeof envFn === "function") env = envFn() || process.env;
    } catch (e) {
      /* the plain environment */
    }
    const script = path.join(__dirname, "rlbot", "coop_bots.py");
    return new Promise((resolve) => {
      const child = spawn(r.python, [script, file], { cwd: path.dirname(r.python), windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env });
      let tail = "";
      const take = (d) => {
        const s = String(d);
        tail = (tail + s).slice(-2000);
        for (const line of s.split(/\r?\n/)) if (line.trim()) log.info("co-op bots: " + line.trim());
      };
      child.stdout.on("data", take);
      child.stderr.on("data", take);
      const timer = setTimeout(() => {
        // RLBot did not finish in time: the script is ours, so it stops (the game and RLBot's server stay)
        try {
          child.kill();
        } catch (e) {
          /* gone */
        }
        resolve({ ok: false, why: "bots" });
      }, BOTS_TIMEOUT_MS);
      child.on("error", (e) => {
        clearTimeout(timer);
        log.warn("co-op bots: " + (e && e.message));
        resolve({ ok: false, why: "bots" });
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        if (code === 0) resolve({ ok: true });
        else {
          log.warn(`co-op bots: the script ended with ${code}: ${tail.split(/\r?\n/).slice(-3).join(" | ")}`);
          resolve({ ok: false, why: "bots" });
        }
      });
    });
  }

  /** how many of these bots tell the plugin when they have loaded: the ones with our relay in front that was told where */
  function reports(cars) {
    return cars.filter((c) => {
      try {
        const spec = JSON.parse(fs.readFileSync(String(c.botToml).replace(/\.bot\.toml$/i, ".bots.json"), "utf8"));
        return fs.readFileSync(c.botToml, "utf8").includes("#bots_relay") && !!(spec.ready && spec.ready.box);
      } catch (e) {
        return false; // no relay: an original bot, one of the game's own
      }
    }).length;
  }

  return { prepare, spawnBots, reports, pluginStatus, running, resources };
}

module.exports = { makeGame, testRun };
