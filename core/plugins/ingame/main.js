// @ts-check
"use strict";

/**
 * The hub inside Rocket League, the part that runs it: when Rocket League is open and nothing is being played, our
 * BakkesMod plugin loads the background arena and shows the hub over it (scene.js decides). A match, a drill, a co-op
 * game and the player's own training keep the game to themselves; afterwards the hub comes back.
 *
 * The picture itself and the input: core/boot/ingame.js and bakkesmod/src/ingame_game.cpp.
 */

const { next, sceneOf, shotOf, arenaAfter, ARENAS } = require("./scene");

/** the phases in which a drill (the game's drills.js) or a co-op game (our plugin's status) has Rocket League */
const DRILL_BUSY = new Set(["preparing", "launching", "loading", "ready", "running", "choice", "between", "restarting", "closing"]);
const COOP_BUSY = new Set(["wait", "opening", "listening", "joining", "joined", "playing"]);

/** @param {any} ctx */
module.exports = function activate(ctx) {
  const host = /** @type {any} */ (globalThis).__rlcIngameHost;
  ctx.actions.register("state", () => ({ active: !!host }), { duringMatch: true });
  if (!host) return undefined;
  // the menu flies the camera (scene.js names the shots) and moves the car
  let arena = ""; // the one behind the menu now
  /** @type {any} */ let shot = null; // where the menu wants the camera: sent again when an arena is new
  ctx.actions.register("shot", (/** @type {any} */ p) => {
    if (!shotOf(p, arena)) return false;
    shot = p;
    return host.send(shotOf(p, arena));
  }, { duringMatch: true });
  ctx.actions.register("car", (/** @type {any} */ p) => host.send({ t: "car", what: String((p && p.what) || "") }), { duringMatch: true });
  // Rocket League's own menu, its settings among them: over the arena, the hub waits until it is closed
  ctx.actions.register("rocketLeague", (/** @type {any} */ p) => {
    if (p && p.close) return host.send({ t: "rlmenu", on: false });
    const s = bm() && bm().status();
    return !!(s && s.alive && s.where === "freeplay") && host.send({ t: "rlmenu" });
  });
  ctx.actions.register("window", () => host.on.window && host.on.window());

  const bm = () => (ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null);
  let menuSince = 0;
  let sentAt = 0;
  let askedAt = 0;
  let pid = 0; // the Rocket League that was told

  /** a match, a drill or a co-op game: the game belongs to it */
  function busy(/** @type {any} */ status) {
    const st = ctx.game.state();
    if (st && st.pendingMatch != null) return true;
    if (status.coop && COOP_BUSY.has(String(status.coop.phase))) return true;
    try {
      const drills = ctx.game.get("main", "drills");
      const d = drills && typeof drills.status === "function" ? drills.status() : null;
      return !!(d && DRILL_BUSY.has(String(d.phase)));
    } catch (e) {
      return false;
    }
  }

  function tick() {
    const link = bm();
    if (!link || typeof link.status !== "function") return;
    const now = Date.now();
    const s = link.status() || {};
    menuSince = s.alive && s.where === "menu" ? menuSince || now : 0;
    const what = next({ alive: !!s.alive, where: String(s.where), busy: busy(s), asked: now - askedAt < 60000, menuFor: menuSince ? now - menuSince : 0, sentFor: now - sentAt, fresh: !!s.pid && s.pid === pid && (s.ingame !== false || now - sentAt < 8000) });
    if (what !== "scene") return;
    const last = arena || ARENAS[Math.floor(Math.random() * ARENAS.length)];
    const map = arenaAfter(String(ctx.settings.get("arena")), last);
    const o = sceneOf(map);
    if (!link.send("ingame", shot ? { ...o, ...shotOf(shot, map), t: undefined } : o)) return;
    arena = map;
    ctx.log.info(`the hub shows in Rocket League (${arena}, from: ${s.where})`);
    sentAt = now;
    askedAt = 0;
    pid = s.pid || 0;
  }

  host.on.show = () => {
    askedAt = Date.now();
  };
  host.on.open = () => {
    const rl = ctx.services.has("rl-window") ? ctx.services.get("rl-window") : null;
    if (rl && typeof rl.open === "function") rl.open();
  };
  host.on.window = () => {
    ctx.settings.set("on", false);
    const { app } = host.electron;
    app.relaunch();
    app.quit();
  };
  const offArena = ctx.settings.onChange((/** @type {any} */ e) => {
    if (!e || e.key !== "arena") return;
    sentAt = 0;
    pid = 0; // the new arena at once when ours is loaded
  });
  const timer = setInterval(() => {
    try {
      tick();
    } catch (e) {
      ctx.log.warn("in the game:", e);
    }
  }, 1000);
  if (timer && typeof timer.unref === "function") timer.unref();

  return () => {
    clearInterval(timer);
    if (typeof offArena === "function") offArena();
    host.on.show = host.on.open = host.on.window = null;
    const link = bm();
    // Rocket League stays open: its own menu back
    if (link) link.send("ingame", { on: false });
  };
};
