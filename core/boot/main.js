// @ts-check
"use strict";

/**
 * BoostHub — entry point in the game's main process.
 *
 * The installer adds one line at the end of the game's main.js that calls boot() with a `scope`
 * function: it runs code inside main.js, so the core can reach the game's own top-level functions.
 * engine/league.js gets the same kind of line (globalThis.__rlcCoreScopes.league).
 *
 * Everything else of the core lives outside the game, in <install>/core, so updating the core never
 * needs the game files to be patched again.
 */

const fs = require("fs");
const path = require("path");

const CORE_DIR = path.resolve(__dirname, "..");

/** @param {{ scope?: (code: string, value?: any) => any }} hostArgs */
function boot(hostArgs) {
  const electron = require("electron");
  const { app } = electron;
  const { Logger } = require("../kernel/logger");
  const { Kernel } = require("../kernel/kernel");
  const { GameAdapter } = require("../game/adapter");
  const { WindowLink } = require("./window");

  const coreVersion = readJson(path.join(CORE_DIR, "package.json")).version || "0.0.0";
  const installRoot = path.resolve(process.resourcesPath, "..", "..");
  const userData = app.getPath("userData");
  const dataDir = path.join(userData, "rlc-core");
  const gameAppDir = app.getAppPath();
  const gameVersion = app.getVersion();

  const debug = !!readJson(path.join(dataDir, "settings.json")).values?.core?.debug;
  const logger = new Logger({ file: path.join(installRoot, "logs", "core.log"), level: debug ? "debug" : "info" });
  const log = logger.child("boot");
  log.info(`---- BoostHub ${coreVersion} on RL Career Hub ${gameVersion} ----`);
  try {
    const semver = require("../kernel/semver");
    if (semver.parse(gameVersion) && semver.compare(gameVersion, "0.2.0-beta.38") < 0) log.warn(`RL Career Hub ${gameVersion} is older than BoostHub is made for (0.2.0-beta.38): some features miss game parts`);
  } catch (e) {
    /* only a log line */
  }

  const kernel = new Kernel({
    coreVersion,
    gameVersion,
    dataDir,
    logger,
    pluginDirs: [
      { path: path.join(CORE_DIR, "plugins"), source: "builtin" },
      { path: path.join(installRoot, "plugins"), source: "user" },
    ],
  });

  const engine = findLoaded(/[\\/]engine[\\/]league\.js$/);
  // main.js, plus every engine file the installer opened (league, titles, events, world, season-history)
  const scopes = { ...(/** @type {any} */ (globalThis).__rlcCoreScopes || {}), main: hostArgs && hostArgs.scope };
  new GameAdapter({ kernel, scopes, engine, logger: logger.child("game") }).attach();

  /** @type {any} */
  let languages = null;
  const language = () => (languages ? languages.active() : readJson(path.join(userData, "language.json")).language || "en");
  const windowLink = new WindowLink({ electron, kernel, coreDir: CORE_DIR, gameAppDir, logger: logger.child("window"), language });
  windowLink.attach();
  // the hub drawn inside Rocket League instead of its own window (the "ingame" plugin: unless the player chose the window)
  if (scopes.main && require("./ingame").wanted(dataDir)) {
    try {
      const { Ingame } = require("./ingame");
      const ingame = new Ingame({ electron, scope: scopes.main, logger: logger.child("ingame"), dataDir, version: coreVersion, language });
      if (!ingame.alone()) {
        log.info("the hub runs already in Rocket League: this second start ends");
        return app.exit(0);
      }
      ingame.attach();
      /** @type {any} */ (globalThis).__rlcIngameHost = ingame;
    } catch (e) {
      log.error("the hub stays in its own window:", e);
    }
  }
  // why the app disappeared or its window went empty: written down, and the window loads itself again
  try {
    require("./crash-log").watchCrashes({ app, logger: logger.child("crash"), dataDir, version: coreVersion });
  } catch (e) {
    log.error("crashes are not written down:", e);
  }
  // BoostHub's own icon on its windows: the taskbar showed the plain game's, the same as RL Career Hub's
  const appIcon = path.join(CORE_DIR, "assets", "boosthub.ico");
  if (process.platform === "win32" && fs.existsSync(appIcon)) {
    app.on("browser-window-created", (/** @type {any} */ _e, /** @type {any} */ win) => {
      try {
        win.setIcon(appIcon);
      } catch (e) {
        log.warn("window icon:", /** @type {Error} */ (e).message);
      }
    });
  }

  kernel.registerAction("core", "app.restart", () => {
    log.info("restart asked from the core menu");
    app.relaunch();
    app.quit();
    return true;
  });
  kernel.registerAction("core", "paths", () => ({ installRoot, dataDir, plugins: path.join(installRoot, "plugins"), logs: path.join(installRoot, "logs") }));
  kernel.registerAction("core", "openFolder", (p) => {
    const map = { plugins: path.join(installRoot, "plugins"), logs: path.join(installRoot, "logs"), data: dataDir };
    const dir = map[/** @type {"plugins"|"logs"|"data"} */ (p && p.which)];
    if (!dir) throw new Error("unknown folder");
    fs.mkdirSync(dir, { recursive: true });
    electron.shell.openPath(dir);
    return true;
  });

  require("./updates").setupGameUpdates({ kernel, installRoot, logger: logger.child("update") });

  // BoostHub's own updates from the GitHub releases (put in place at the start, see applyUpdate below)
  const { SelfUpdater } = require("./self-update");
  const updater = new SelfUpdater({
    kernel,
    installRoot,
    updatesDir: path.join(dataDir, "updates"),
    logger: logger.child("updates"),
    restart: () => {
      app.relaunch();
      app.quit();
    },
  });
  // whoever opens Rocket League waits for this first: an update goes in before the game is there, not while it runs
  kernel.services.provide("start-update", "core", {
    first: () =>
      updater.first({
        setUp: async () => {
          const s = await kernel.invoke("setup", "status");
          return !s || s.done !== false;
        },
        open: async () => {
          const rl = kernel.services.get("rl-window");
          return rl && rl.running ? rl.running() : null;
        },
        free: () => !kernel.matchRunning() && !kernel.currentState(),
      }),
    view: () => ({ ...updater.view(), waiting: updater.waiting }),
    skip: () => updater.skip(),
  });

  kernel.start();

  try {
    updater.start();
    // (a moment later: the plugins are all up by then)
    setTimeout(() => kernel.services.get("start-update").first(), 100);
  } catch (e) {
    log.error("the updater could not start:", e);
  }
  app.on("before-quit", () => {
    updater.stop();
    kernel.stop();
  });

  // language packs: added to the game before it reads its language setting (that happens when the window asks)
  const { Languages } = require("./languages");
  let gameI18n = findLoaded(/[\\/]renderer[\\/]i18n\.js$/);
  if (!gameI18n && scopes.main) {
    try {
      gameI18n = scopes.main("I18N");
    } catch (e) {
      gameI18n = null;
    }
  }
  // opening a career: the game's slow walk over all text patterns, shortened (the first text builds its list: early,
  // while nobody waits for it)
  try {
    if (require("./quick-texts").quickTexts(gameI18n, logger.child("texts"))) setTimeout(() => gameI18n.localize("BoostHub"), 3000).unref();
  } catch (e) {
    log.warn("stored texts:", e);
  }
  languages = new Languages({ kernel, logger: logger.child("lang"), gameAppDir, installRoot, i18n: gameI18n });
  try {
    languages.attach();
  } catch (e) {
    log.error("language packs could not be added:", e);
  }
  windowLink.languages = languages;
  // plugin texts written in the main process (mails, news, posts) follow the game's language too: ctx.t
  kernel.lookup = (en, code) => languages.lookup(en, code);
  /** @type {any} */ (globalThis).__rlcCore = kernel;
  return kernel;
}

/** A module the game already loaded. @param {RegExp} re */
function findLoaded(re) {
  for (const [file, mod] of Object.entries(require.cache)) {
    if (re.test(file) && mod) return mod.exports;
  }
  return null;
}

/** @param {string} file */
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
  } catch (e) {
    return {};
  }
}

/**
 * A downloaded update goes in now, before anything of the core is loaded. true: files changed, so this boot file
 * is loaded again (it may be new too).
 */
function applyUpdate() {
  const { app } = require("electron");
  const installRoot = path.resolve(process.resourcesPath, "..", "..");
  const updatesDir = path.join(app.getPath("userData"), "rlc-core", "updates");
  if (!fs.existsSync(path.join(updatesDir, "staged", "ready.json"))) return false;
  const logFile = path.join(installRoot, "logs", "core.log");
  const write = (/** @type {string} */ level, /** @type {string} */ msg) => {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} [updates] ${msg}\n`);
    } catch (e) {
      /* the log is optional */
    }
  };
  const r = require("./apply-update").applyStaged({ installRoot, updatesDir, log: write });
  return r.applied;
}

let applied = false;

module.exports = {
  boot(/** @type {any} */ hostArgs) {
    try {
      if (!applied) {
        applied = true;
        if (applyUpdate()) {
          // the new files: this boot file and everything it loads, fresh from disk
          for (const file of Object.keys(require.cache)) if (file.startsWith(CORE_DIR + path.sep)) delete require.cache[file];
          return require("./main").boot(hostArgs);
        }
      }
      return boot(hostArgs);
    } catch (e) {
      // the game must always start, even if the core can't
      console.error("[rlc-core] could not start:", e);
      try {
        const dir = path.resolve(process.resourcesPath, "..", "..", "logs");
        fs.mkdirSync(dir, { recursive: true });
        fs.appendFileSync(path.join(dir, "core.log"), `${new Date().toISOString()} ERROR [boot] could not start: ${(e && /** @type {any} */ (e).stack) || e}\n`);
      } catch (e2) {
        /* nothing left to try */
      }
      return null;
    }
  },
};
