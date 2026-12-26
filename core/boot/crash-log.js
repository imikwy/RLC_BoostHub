// @ts-check
"use strict";

const fs = require("fs");
const path = require("path");

/**
 * What happened when the app just disappears or its window goes empty. Neither the hub nor Electron says anything
 * then: the log simply ends (mafe's report). Now
 *   - a window or a helper process (graphics, network) that ends by itself is written down with its reason;
 *   - the hub's window loads itself again: the career lives in the main process and is not lost;
 *   - a session that ended without closing is noted at the next start.
 */

const RELOADS = 2; // within
const WITHIN_MS = 5 * 60 * 1000;
const MAIN_PAGE = /\/renderer\/index\.html(\?|#|$)/;

/** may the window load itself again: not over and over when it breaks right away. @param {number[]} times (changed) */
function mayReload(times, now = Date.now()) {
  while (times.length && now - times[0] > WITHIN_MS) times.shift();
  if (times.length >= RELOADS) return false;
  times.push(now);
  return true;
}

/** is that process still there (a second hub on the same data is no crash) @param {number} pid */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return /** @type {any} */ (e).code === "EPERM";
  }
}

/**
 * The mark of a running session. Returns what the session before left behind ({ pid, since, version }) when it did not
 * close, else null. @param {string} file @param {{ pid: number, since: string, version: string }} me
 */
function openSession(file, me) {
  let left = null;
  try {
    const was = JSON.parse(fs.readFileSync(file, "utf8"));
    if (was && Number.isInteger(was.pid) && was.pid !== me.pid) {
      if (alive(was.pid)) return null; // it still runs (or its number went to another program): its mark stays
      left = was;
    }
  } catch (e) {
    /* closed properly, or the first start */
  }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(me));
  } catch (e) {
    /* only a note */
  }
  return left;
}

/** @param {string} file @param {number} pid */
function closeSession(file, pid) {
  try {
    if (JSON.parse(fs.readFileSync(file, "utf8")).pid === pid) fs.unlinkSync(file);
  } catch (e) {
    /* already gone */
  }
}

/** @param {{ app: any, logger: any, dataDir: string, version: string }} o */
function watchCrashes({ app, logger: log, dataDir, version }) {
  const file = path.join(dataDir, "session.json");
  const left = openSession(file, { pid: process.pid, since: new Date().toISOString(), version });
  if (left) log.warn(`the session before (BoostHub ${left.version}, started ${left.since}) ended without closing: a crash, the Task Manager or the PC went off`);
  process.on("exit", () => closeSession(file, process.pid));

  const reloads = /** @type {number[]} */ ([]);
  app.on("render-process-gone", (/** @type {any} */ _e, /** @type {any} */ wc, /** @type {any} */ d) => {
    try {
      const { reason, exitCode } = d || {};
      if (reason === "clean-exit") return;
      const url = wc && !wc.isDestroyed() ? String(wc.getURL()).replace(/\\/g, "/") : "";
      log.error(`a window ended by itself: ${reason} (${exitCode}), page ${url.split(/[?#]/)[0].split("/").pop() || "?"}`);
      if (!MAIN_PAGE.test(url)) return;
      if (reason === "killed") return; // somebody ended it on purpose
      if (!mayReload(reloads)) return log.error("the hub's window ended again and again: it is not loaded any more");
      setTimeout(() => {
        try {
          if (wc.isDestroyed()) return;
          wc.reload();
          log.info("the hub's window was loaded again, the career is still open");
        } catch (e) {
          log.error("the window could not be loaded again:", e);
        }
      }, 500);
    } catch (e) {
      log.error("window ended:", e);
    }
  });
  app.on("child-process-gone", (/** @type {any} */ _e, /** @type {any} */ d) => {
    if (!d || d.reason === "clean-exit") return;
    log.warn(`a helper process ended by itself: ${d.type}${d.name ? ` (${d.name})` : ""}, ${d.reason} (${d.exitCode})`);
  });
}

module.exports = { watchCrashes, openSession, closeSession, mayReload, RELOADS, WITHIN_MS };
