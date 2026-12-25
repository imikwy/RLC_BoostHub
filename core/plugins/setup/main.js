"use strict";

/**
 * Setup wizard (main process): looks at the PC once, explains it in plain words, fixes what one click can fix.
 *
 * The window part opens the wizard on the first start; it asks here for the facts (probe.js), and checks.js says
 * what they mean. Fixes:
 *   hub-bm   the game's own BakkesMod part: the game's repair (ensureBakkesSetup / bakkesSetup.repairDetailed),
 *            only while Rocket League is closed
 *   own-bm   BoostHub's BakkesMod plugin: car-presets installs it ("bm-plugin" service), same rule
 * After a fix we look again a moment later: a DLL that was copied and is gone (or empty) then means the antivirus
 * took it. Links open in the browser; nothing is downloaded by BoostHub.
 *
 * ctx.data: { done: { at, version } | undefined, placed: { hub, own } } (placed: when a fix put that DLL in place)
 */

const path = require("path");
const probe = require("./probe");
const checks = require("./checks");
const replays = require("./replay-commands");

const L = (de, en) => ({ de, en });

/**
 * @param {any} ctx
 * @param {any} [env] probe.defaultEnv() unless a test gives its own
 */
function start(ctx, env) {
  env = env || probe.defaultEnv();
  const hub = probe.hubApi(ctx);
  const data = () => {
    const d = ctx.data.load();
    if (!d.placed || typeof d.placed !== "object") d.placed = {};
    return d;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** facts + what they mean; payload from the window: { plugins, restartNeeded, refresh } */
  async function look(p = {}) {
    const facts = await probe.collect(ctx, env, { refresh: !!p.refresh, plugins: p.plugins || null, restartNeeded: !!p.restartNeeded, updates: p.updates || null, placed: data().placed });
    if (facts.saves) facts.saves.broken = ctx.game.unreadableSaves ? ctx.game.unreadableSaves() : [];
    return { facts: publicFacts(facts), ...checks.view(facts) };
  }

  /** the game's BakkesMod repair; refuses while Rocket League runs */
  async function fixHub() {
    if ((await probe.running(hub, "RocketLeague.exe")) === true) return { ok: false, why: L("Rocket League läuft: schliesse es zuerst.", "Rocket League is running: close it first.") };
    const refresh = hub.fn("refreshMachine");
    if (refresh) refresh();
    const machine = hub.get("machine");
    const bmDir = machine && machine.bmDir;
    if (!bmDir) return { ok: false, why: L("BakkesMod wurde nicht gefunden.", "BakkesMod was not found.") };
    const bs = hub.get("bakkesSetup");
    const paths = hub.get("paths");
    const pluginDll = paths && paths.pluginDll;
    const before = bs && typeof bs.inspect === "function" ? bs.inspect(bmDir, pluginDll) : null;
    let r = null;
    const ensure = hub.fn("ensureBakkesSetup");
    if (ensure) r = ensure("BoostHub setup");
    else if (bs && typeof bs.repairDetailed === "function") {
      const app = hub.get("app");
      r = bs.repairDetailed(bmDir, pluginDll, app && typeof app.getVersion === "function" ? app.getVersion() : undefined);
    } else return { ok: false, why: L("Diese Version von RL Career Hub hat keine Reparatur, die BoostHub aufrufen kann. Nutze die Setup-Seite von RL Career Hub.", "This version of RL Career Hub has no repair BoostHub can call. Use RL Career Hub's Setup page.") };
    r = r || { ok: false, fixed: [], errors: [] };
    ctx.log.info(`BakkesMod repair: ok=${!!r.ok} fixed=[${(r.fixed || []).join(", ")}] errors=[${(r.errors || []).join(" | ")}]`);
    // the DLL was copied now: remember it, so a later "gone" is read as the antivirus
    const wasMissing = before && before.checks && before.checks.plugin && !before.checks.plugin.ok;
    if (wasMissing && env.size(path.join(bmDir, "plugins", "rlcareermode.dll")) > 0) {
      data().placed.hub = new Date().toISOString();
      ctx.data.save();
      await sleep(env.verifyMs());
    }
    return { ok: !!r.ok, fixed: r.fixed || [], errors: r.errors || [] };
  }

  /** BoostHub's own BakkesMod plugin, through car-presets */
  async function fixOwn() {
    const svc = ctx.services.get("bm-plugin");
    if (!svc || typeof svc.installNow !== "function") return { ok: false, why: L("Das Plugin \"Auto-Presets\" läuft nicht.", "The \"Auto-Presets\" plugin is not running.") };
    if ((await probe.running(hub, "RocketLeague.exe")) === true) return { ok: false, why: L("Rocket League läuft: schliesse es zuerst.", "Rocket League is running: close it first.") };
    const before = svc.state();
    const after = await svc.installNow();
    const ok = !!(after && after.dll && after.line && after.same);
    if (ok && before && !(before.dll && before.same)) {
      data().placed.own = new Date().toISOString();
      ctx.data.save();
      await sleep(env.verifyMs());
    }
    const why = !ok && after && after.last && after.last.why ? L(`Nicht installiert: ${after.last.why}`, `Not installed: ${after.last.why}`) : null;
    return { ok, why };
  }

  // the hub's commands that save a match's replay (replay-commands.js): before every match, for at the start the hub
  // does not know BakkesMod's folder yet
  const allowReplays = () => {
    try {
      const machine = hub.get("machine");
      const added = replays.allow(machine && machine.bmDir);
      if (added.length) ctx.log.info(`replays of career matches: BakkesMod now takes ${added.join(", ")}`);
    } catch (e) {
      ctx.log.warn("replays of career matches: BakkesMod's list of commands could not be extended:", e);
    }
  };
  ctx.events.on("game:match-starting", allowReplays);

  ctx.actions.register("status", () => ({ done: !!data().done }));
  /**
   * Rocket League newer than BakkesMod: after a Rocket League update BakkesMod needs its own, and until then it asks
   * "inject anyway?" or stays out of the game, and every match in the hub fails without a clear reason (2026-12-18,
   * build 261215). Told once per Rocket League build: the window shows a notice (and the setup page has the details).
   */
  ctx.actions.register("versionCheck", () => {
    try {
      const machine = hub.get("machine");
      const build = machine && machine.rl && machine.rl.buildId ? String(machine.rl.buildId) : null;
      const discover = hub.get("discover");
      const sup = discover && typeof discover.bakkesModSupport === "function" ? discover.bakkesModSupport() || {} : {};
      // Epic's builds are their own list ("++Prime+Update61-CL-537469"); the game's list is Steam's numbers only
      const builds = probe.supportedFor(machine && machine.bmDir, machine && machine.rl && machine.rl.platform, sup.supportedBuilds);
      if (!build || !builds.length || builds.includes(build)) return { ok: true };
      const d = data();
      if (d.toldBuild === build) return { ok: false, build, told: true };
      d.toldBuild = build;
      ctx.data.saveNow();
      ctx.log.warn(`Rocket League build ${build} is newer than BakkesMod ${sup.version || "?"} knows (${builds.slice(-2).join(", ")}): BakkesMod needs its update`);
      return { ok: false, build, bm: sup.version || null, told: false };
    } catch (e) {
      return { ok: true };
    }
  });
  ctx.actions.register("look", (p) => look(p || {}));
  ctx.actions.register("fix", async (p) => {
    const id = p && p.id;
    let result;
    try {
      result = id === "hub-bm" ? await fixHub() : id === "own-bm" ? await fixOwn() : { ok: false, why: L("Unbekannte Reparatur.", "Unknown fix.") };
    } catch (e) {
      ctx.log.warn(`fix ${id} failed:`, e);
      const msg = String((e && e.message) || e);
      result = { ok: false, why: L(`Fehlgeschlagen: ${msg}`, `Failed: ${msg}`) };
    }
    return { result, ...(await look({ ...(p || {}), refresh: false })) };
  });
  ctx.actions.register("finish", () => {
    const d = data();
    d.done = { at: new Date().toISOString(), version: ctx.version };
    ctx.data.saveNow();
    return true;
  });
  // the settings page's button ("type": "action"): the window part opens the wizard
  ctx.actions.register("open", () => {
    ctx.ui.push("open", {});
    return null;
  });
  ctx.actions.register("openLink", (p) => {
    const url = checks.LINKS[p && p.which];
    if (!url) throw new Error("unknown link");
    const shell = electronShell();
    if (!shell) return { ok: false, url };
    shell.openExternal(url);
    return { ok: true, url };
  });
  ctx.actions.register("openFolder", (p) => {
    const which = p && p.which;
    let dir = null;
    if (which === "bm-plugins") {
      const machine = hub.get("machine");
      dir = machine && machine.bmDir ? path.join(machine.bmDir, "plugins") : null;
    } else if (which === "saves") {
      const app = hub.get("app");
      dir = app && typeof app.getPath === "function" ? path.join(app.getPath("userData"), "saves") : null;
    }
    if (!dir || !env.exists(dir)) throw new Error("folder not found");
    const shell = electronShell();
    if (shell) shell.openPath(dir);
    return { ok: !!shell, dir };
  });
}

/** Electron's shell in the game's main process; null elsewhere (tests) */
function electronShell() {
  try {
    const e = require("electron");
    return e && e.shell && typeof e.shell.openExternal === "function" ? e.shell : null;
  } catch (e) {
    return null;
  }
}

/** facts as the window may see them: plain data, no paths it does not show anyway */
function publicFacts(f) {
  return { rlRunning: f.rlRunning, hub: f.hub, restartNeeded: f.restartNeeded };
}

/**
 * The desktop (installer\desktop.ps1, the same the installer runs): BoostHub's own icon on its shortcuts, the plain
 * game's "RL Career Hub" desktop shortcut starting BoostHub (the setting "desktopHub"; an RL Career Hub update may put
 * it back, so this runs at every start), "Run as administrator" off for BoostHub's copy of the game. Installs made
 * before get it with the BoostHub update, no new install. Only in the game on Windows, never in a test.
 * @param {any} ctx @param {{ root: string|null, hubDir: string|null, run: (script: string, env: any) => Promise<string> }} io
 */
function desktop(ctx, io) {
  if (!io || !io.root) return null;
  const script = path.join(io.root, "installer", "desktop.ps1");
  let busy = Promise.resolve();
  const apply = (why) => {
    busy = busy.then(async () => {
      const on = ctx.settings.get("desktopHub") !== false;
      try {
        const out = await io.run(script, { BH_ROOT: io.root, BH_HUBDIR: io.hubDir || "", BH_MODE: on ? "on" : "off" });
        const changed = String(out || "")
          .split(/\r?\n/)
          .filter((l) => l.startsWith("CHANGED="))
          .map((l) => l.slice(8).trim());
        if (changed.length) ctx.log.info(`desktop (${why}): ${changed.join(", ")}`);
        return changed;
      } catch (e) {
        ctx.log.warn(`desktop (${why}): ${(e && e.message) || e}`);
        return [];
      }
    });
    return busy;
  };
  if (ctx.settings.onChange) ctx.settings.onChange((e) => e && e.key === "desktopHub" && apply("setting"));
  return apply;
}

/** the real desktop: only in the game (Electron) on Windows, with an installed BoostHub (install.json) */
function realDesktop() {
  if (process.platform !== "win32" || !process.versions.electron || process.env.NODE_TEST_CONTEXT) return null;
  const root = probe.installRoot(probe.defaultEnv(), null);
  if (!root) return null;
  const info = probe.defaultEnv().readJson(path.join(root, "install.json")) || {};
  const cp = require("child_process");
  return {
    root,
    hubDir: typeof info.hubDir === "string" ? info.hubDir : null,
    run: (script, env) =>
      new Promise((resolve, reject) => {
        if (!require("fs").existsSync(script)) return reject(new Error("installer\\desktop.ps1 is missing"));
        cp.execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", script], { windowsHide: true, timeout: 30000, env: { ...process.env, ...env } }, (err, out) => (err ? reject(err) : resolve(out)));
      }),
  };
}

/**
 * The uninstall (Settings → Setup → "Uninstall BoostHub"): the button's action asks the window (ui.js: keep a copy of
 * the saves, delete everything, cancel), "uninstallNow" then starts installer\uninstall.cmd with the answer and closes
 * the game; the uninstall waits for it (installer\uninstall.js). Installs made before the uninstall existed get the
 * launcher "Uninstall RLC BoostHub.bat" in their folder at the next start. io: realUninstall(), a test's own, or null
 * (no install: the button says so).
 * @param {any} ctx @param {{ ensureLauncher: () => boolean, start: (saves: "keep" | "delete") => void } | null} io
 */
function uninstall(ctx, io) {
  ctx.actions.register("uninstall", () => {
    if (!io) return { toast: L("Deinstallieren geht nur in einem installierten BoostHub.", "Uninstalling works only in an installed BoostHub.") };
    ctx.ui.push("uninstall", {});
    return null;
  });
  ctx.actions.register("uninstallNow", (p) => {
    const saves = p && p.saves;
    if (saves !== "keep" && saves !== "delete") throw new Error("keep or delete");
    if (!io) throw new Error("not an installed BoostHub");
    ctx.log.info(`uninstall: started (saves: ${saves}), the game closes`);
    io.start(saves);
    return { ok: true };
  });
  if (io) {
    try {
      if (io.ensureLauncher()) ctx.log.info("uninstall: launcher written into the install folder");
    } catch (e) {
      ctx.log.warn(`uninstall: launcher not written: ${(e && e.message) || e}`);
    }
  }
}

/** the real uninstall: only in the game (Electron) on Windows, with an installed BoostHub (install.json) */
function realUninstall() {
  if (process.platform !== "win32" || !process.versions.electron || process.env.NODE_TEST_CONTEXT) return null;
  const root = probe.installRoot(probe.defaultEnv(), null);
  if (!root) return null;
  const fs = require("fs");
  const os = require("os");
  return {
    ensureLauncher() {
      const lib = require(path.join(root, "installer", "lib.js"));
      if (typeof lib.uninstallLauncher !== "function") return false;
      const file = path.join(root, "Uninstall RLC BoostHub.bat");
      const text = lib.uninstallLauncher("RLC BoostHub");
      let now = null;
      try {
        now = fs.readFileSync(file, "utf8");
      } catch (e) {
        now = null;
      }
      if (now === text) return false;
      fs.writeFileSync(file, text);
      return true;
    },
    start(saves) {
      const cp = require("child_process");
      const src = path.join(root, "installer", "uninstall.cmd");
      if (!fs.existsSync(src)) throw new Error("installer\\uninstall.cmd is missing: run \"Repair or update RLC BoostHub.bat\" first");
      // from %TEMP%: the install folder goes, the window's script must not be in it
      const runner = path.join(os.tmpdir(), "rlc-boosthub-uninstall.cmd");
      fs.copyFileSync(src, runner);
      const line = `""${runner}" "${root}" --${saves === "keep" ? "keep-saves" : "delete-saves"} --wait-pid ${process.pid}"`;
      // detached: a console window of its own, which stays when the game closes
      cp.spawn(process.env.ComSpec || "cmd.exe", ["/d", "/c", line], { detached: true, stdio: "ignore", windowsHide: false, windowsVerbatimArguments: true, cwd: os.tmpdir() }).unref();
      setTimeout(() => require("electron").app.quit(), 300);
    },
  };
}

module.exports = function activate(ctx) {
  start(ctx);
  uninstall(ctx, realUninstall());
  // a moment after the start, so the menu is not held up
  const apply = desktop(ctx, realDesktop());
  if (apply) setTimeout(() => apply("start"), 4000).unref();
};
module.exports.desktop = desktop;
module.exports.start = start;
module.exports.uninstall = uninstall;
