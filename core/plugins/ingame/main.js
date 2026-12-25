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
const FILES = require("./files");

/** the phases in which a drill (the game's drills.js) or a co-op game (our plugin's status) has Rocket League */
const DRILL_BUSY = new Set(["preparing", "launching", "loading", "ready", "running", "choice", "between", "restarting", "closing"]);
const COOP_BUSY = new Set(["wait", "opening", "listening", "joining", "joined", "playing"]);

/** after the last whistle Rocket League has its own moment (the winners' cars): the menu comes after it */
const PODIUM_MS = 8500;

/** Rocket League got this long to open and to answer before the panel says that it does not */
const STUCK_MS = 150 * 1000;
/** nothing opens it at all (the bots are not installed yet, Epic did not start it): no need to wait that long */
const CLOSED_MS = 40 * 1000;
/** BoostHub's title never lies over the screen longer than this, whatever happened under it */
const COVER_MS = 110 * 1000;
/** no Rocket League by then: Epic may have something to say (sign in, an update), and the title would hide it */
const EPIC_MS = 25 * 1000;
/** the player closed Rocket League: the hub in it ends too (it may be closed for a moment to be opened again) */
const LEFT_MS = 12 * 1000;

/** Windows' file windows would open behind the game: the menu asks instead (files.js) @param {any} ctx */
function fileWindows(ctx) {
  /** @type {any} */ let electron = null;
  try {
    electron = require("electron");
  } catch (e) {
    /* tests */
  }
  if (!electron || !electron.dialog || !electron.app) return null;
  const dir = (/** @type {string} */ k) => {
    try {
      return electron.app.getPath(k);
    } catch (e) {
      return "";
    }
  };
  const files = FILES.create({
    dialog: electron.dialog,
    nativeImage: electron.nativeImage,
    dirs: () => ["downloads", "desktop", "documents", "pictures"].map(dir),
    downloads: () => dir("downloads") || dir("documents"),
    ask: (q) => ctx.ui.push("file.ask", q),
    saved: (name) => ctx.ui.push("file.saved", { name }),
    log: ctx.log,
  });
  ctx.actions.register("file.answer", (/** @type {any} */ q) => files.answer(q && q.id != null ? q.id : null), { duringMatch: true });
  ctx.actions.register("file.list", (/** @type {any} */ q) => files.list(((q && q.exts) || []).map(String)), { duringMatch: true });
  ctx.actions.register("file.read", (/** @type {any} */ q) => files.read(q && q.id), { duringMatch: true });
  return files;
}

/** @param {any} ctx */
module.exports = function activate(ctx) {
  const host = /** @type {any} */ (globalThis).__rlcIngameHost;
  /** the arena, and whether it may stand still as a picture @param {string} map */
  const sceneNow = (map) => ({ ...sceneOf(map), still: String(ctx.settings.get("still")) });
  // what the choice of the menu needs to know: which one is on, and whether the other one can work on this PC
  const needs = () => {
    const link = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    const s = link && typeof link.state === "function" ? link.state() || {} : {};
    return !link || s.enabled === false ? "plugin" : !s.dir ? "bakkesmod" : "";
  };
  /** can the player see this menu in Rocket League? The window holds its music until then */
  // declared up here: in the hub's own window nothing below the early return runs, and "state" is asked there too
  let visible = false;
  ctx.actions.register("state", () => ({ active: !!host, visible, needs: needs() }), { duringMatch: true });
  if (!host) return () => {};
  const files = fileWindows(ctx);
  // the menu flies the camera (scene.js names the shots) and moves the car
  let arena = ""; // the one behind the menu now
  /** @type {any} */ let shot = null; // where the menu wants the camera: sent again when an arena is new
  ctx.actions.register("shot", (/** @type {any} */ p) => {
    if (!shotOf(p, arena)) return false;
    shot = p;
    return host.send(shotOf(p, arena));
  }, { duringMatch: true });
  ctx.actions.register("car", (/** @type {any} */ p) => host.send({ t: "car", what: String((p && p.what) || "") }), { duringMatch: true });
  ctx.actions.register("rumble", (/** @type {any} */ p) => {
    const part = (/** @type {any} */ v) => Math.max(0, Math.min(1, Number(v) || 0));
    return host.send({ t: "rumble", big: part(p && p.big), small: part(p && p.small), ms: Math.max(0, Math.min(1000, Number(p && p.ms) || 0)) });
  }, { duringMatch: true });
  // Rocket League's own menu, its settings among them: over the arena, the hub waits until it is closed
  ctx.actions.register("rocketLeague", (/** @type {any} */ p) => {
    if (p && p.close) return host.send({ t: "rlmenu", on: false });
    const s = bm() && bm().status();
    return !!(s && s.alive && s.where === "freeplay") && host.send({ t: "rlmenu" });
  });
  // free play while a match is searched: the menu steps aside in its own arena; back with a key held there, or from here
  ctx.actions.register("free", (/** @type {any} */ p) => {
    if (!p || !p.on) return host.send({ t: "free", on: false });
    const s = bm() && bm().status();
    if (!(s && s.alive && s.where === "freeplay")) return false;
    const text = (/** @type {any} */ v) => String(v == null ? "" : v).slice(0, 120);
    return host.send({ t: "free", on: true, title: text(p.title), sub: text(p.sub), back: text(p.back), mode: Number(p.mode) || 0, since: Math.max(0, Number(p.since) || 0) });
  }, { duringMatch: true });
  host.on.free = () => ctx.ui.push("free", { on: false });
  // training's free play: the menu stands in free play itself, so the player just drives off, in the arena they picked
  let driving = false;
  ctx.actions.register("drive", async (/** @type {any} */ p) => {
    const status = () => (bm() && bm().status()) || {};
    if (driving || !p) return false;
    driving = true;
    try {
      // the plugin reports in once in a while: right after a career opened its last word can be an old one
      const ready = () => status().alive && status().where === "freeplay";
      for (let i = 0; i < 12 && !ready(); i++) await new Promise((r) => setTimeout(r, 250));
      if (!ready()) return false;
      const map = String(p.map || "");
      if (/^[A-Za-z0-9_]{3,48}$/.test(map) && map.toLowerCase() !== arena.toLowerCase()) {
        const o = sceneNow(map);
        if (!bm().send("ingame", shot ? { ...o, ...shotOf(shot, map), t: undefined } : o)) return false;
        arena = map;
        sentAt = Date.now();
        ctx.events.emit("ingame:scene", { arena: map });
        // it is loaded when the game was away for a moment and our scene stands again
        const t0 = Date.now();
        let gone = false;
        for (;;) {
          await new Promise((r) => setTimeout(r, 250));
          const s = status();
          const up = !!s.alive && s.where === "freeplay" && s.showroom !== false;
          if (!up) gone = true;
          else if (gone || Date.now() - t0 > 7000) break;
          if (Date.now() - t0 > 35000) return false;
        }
        await new Promise((r) => setTimeout(r, 700));
      }
      const text = (/** @type {any} */ v) => String(v == null ? "" : v).slice(0, 120);
      return !!host.send({ t: "free", on: true, title: text(p.title), sub: text(p.sub), back: text(p.back), mode: 0, since: 0, drive: true });
    } finally {
      driving = false;
    }
  }, { duringMatch: true });
  ctx.actions.register("window", () => host.on.window && host.on.window());
  // "Quit game": Rocket League first, then the hub, also when Rocket League cannot be closed
  ctx.actions.register("quit", async () => {
    ctx.log.info("quit: Rocket League and the hub");
    const rl = rlWindow();
    try {
      if (rl && typeof rl.close === "function") await rl.close();
    } catch (e) {
      ctx.log.warn("quit: Rocket League:", e);
    }
    host.electron.app.quit();
    return true;
  });

  const bm = () => (ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null);
  let menuSince = 0;
  let sentAt = 0;
  let askedAt = 0;
  let pid = 0; // the Rocket League that was told
  let endedAt = 0; // the last match of the hub was over
  let told = { playing: false, pid: 0 }; // what it knows about a match

  /** a match, a drill or a co-op game: the game belongs to it */
  function busy(/** @type {any} */ status) {
    const st = ctx.game.state();
    if (st && st.pendingMatch != null) return true;
    if (status.coop && COOP_BUSY.has(String(status.coop.phase))) return true;
    return drilling();
  }
  function drilling() {
    try {
      const drills = ctx.game.get("main", "drills");
      const d = drills && typeof drills.status === "function" ? drills.status() : null;
      return !!(d && DRILL_BUSY.has(String(d.phase)));
    } catch (e) {
      return false;
    }
  }

  let drilled = false; // a drill had the game at the last look
  let left = false; // and is over: the game still stands in its arena

  /** the next ranked match is offered or searched from the end screen (hold Square / X): the player stays there */
  function searchesInGame() {
    const r = ctx.services.has("ranked") ? ctx.services.get("ranked") : null;
    return !!(r && typeof r.nextHolds === "function" && r.nextHolds());
  }

  const rlWindow = () => (ctx.services.has("rl-window") ? ctx.services.get("rl-window") : null);
  let quietSince = Date.now(); // no answer from Rocket League since
  let seen = false; // the menu was there once
  let closedSince = 0; // it is surely not running since

  // BoostHub's title over Rocket League while it opens: from the first moment until our arena stands in the game
  let coverSince = 0;
  let coverSeen = false; // Rocket League was there under it
  let coverAsk = false;
  let shownSince = 0;
  const showCover = () => {
    coverSince = Date.now();
    coverSeen = coverAsk = false;
    try {
      host.showCover();
    } catch (e) {
      coverSince = 0;
      ctx.log.warn("the title over Rocket League:", e);
    }
  };
  const uncover = () => {
    coverSince = 0;
    host.dropCover();
  };
  // (a moment later: the plugin that opens Rocket League starts after this one)
  const covering = setTimeout(async () => {
    const rl = rlWindow();
    if (typeof host.showCover !== "function" || !rl || typeof rl.running !== "function" || needs()) return;
    if ((await rl.running()) !== false) return void restartFirst(rl); // open already: the menu is there in a moment, or it cannot be
    showCover();
    sayUpdate();
  }, 150);
  // an update of BoostHub goes in before Rocket League opens (core/boot/self-update.js): the title says how far it is
  const update = () => {
    const u = ctx.services.has("start-update") ? ctx.services.get("start-update") : null;
    return u && typeof u.view === "function" ? u : null;
  };
  const updating = () => !!(update() && update().view().waiting);
  /** @type {any} */ let saying = null;
  function sayUpdate() {
    if (!update() || typeof host.coverSay !== "function") return;
    const say = () => {
      const u = update().view();
      const v = { v: u.version || "", p: u.bytes ? Math.min(100, Math.round((u.done / u.bytes) * 100)) : 0 };
      const skip = ctx.t({ de: "Ohne Update starten", en: "Start without the update" });
      if (u.waiting && u.phase === "downloading") host.coverSay({ text: ctx.t({ de: "Update {v} wird geladen · {p} %", en: "Downloading update {v} · {p}%" }, v), share: v.p / 100, skip });
      else if (u.waiting && u.phase === "ready") host.coverSay({ text: ctx.t({ de: "Update {v} wird eingespielt, BoostHub startet kurz neu", en: "Update {v} is put in place, BoostHub restarts for a moment" }, v), share: 1 });
      else host.coverSay(null);
      if (!u.waiting) clearInterval(saying);
    };
    saying = setInterval(say, 250);
  }
  host.on.skip = () => update() && update().skip();

  // Rocket League is open, but this menu cannot be seen in it: it still has the plugin of the BoostHub before this one
  // (the file is locked while the game runs), or it was started without BakkesMod. The hub would be running with nobody
  // seeing it, only its music could be heard (2026-12-23, right after the update). It has to start once more.
  let asking = false; // the player says when
  function restartFirst(/** @type {any} */ rl) {
    if (typeof rl.restart !== "function") return;
    const link = bm();
    const p = (link && typeof link.state === "function" && link.state()) || {};
    if (p.enabled === false || !p.dir) return;
    const s = (typeof link.status === "function" && link.status()) || {};
    if (p.same === false) {
      // in its menu or in free play nothing is lost
      if (s.alive && (s.where === "menu" || s.where === "freeplay") && !busy(s)) return void again(rl);
      return ask();
    }
    if (s.alive || typeof rl.forUs !== "function") return;
    Promise.resolve(rl.forUs()).then((/** @type {any} */ ours) => ours === false && ask(), () => {});
  }
  function ask() {
    if (asking || typeof host.askRestart !== "function") return;
    asking = true;
    ctx.log.info("Rocket League is open without this BoostHub's plugin: the player is asked to restart it");
    host.askRestart();
  }
  function again(/** @type {any} */ rl) {
    asking = false;
    if (typeof host.tell === "function") host.tell(false);
    quietSince = Date.now();
    seen = false;
    if (typeof host.showCover === "function") showCover();
    Promise.resolve(rl.restart()).catch((/** @type {any} */ e) => ctx.log.warn("Rocket League could not be restarted:", e));
  }
  host.on.restart = () => rlWindow() && again(rlWindow());
  let hiddenSince = 0;
  function look(/** @type {any} */ s, /** @type {number} */ now) {
    const there = !!s.alive && (typeof host.watched !== "function" || host.watched());
    hiddenSince = there ? 0 : hiddenSince || now;
    // another arena, a match loading: gone for a moment only
    const on = there || (visible && now - hiddenSince < 6000);
    if (on === visible) return;
    visible = on;
    if (ctx.ui) ctx.ui.push("visible", { on });
  }
  function cover(/** @type {any} */ s, /** @type {number} */ now) {
    if (!coverSince) return;
    const there = s.alive && s.where === "freeplay" && host.watched();
    shownSince = there ? shownSince || now : 0;
    if ((shownSince && now - shownSince >= 700) || now - coverSince > (coverSeen ? COVER_MS : EPIC_MS) || (s.alive && busy(s))) {
      const rl = rlWindow();
      uncover();
      if (there && rl && typeof rl.toGame === "function") rl.toGame("the menu is there");
      return;
    }
    if (coverSeen || coverAsk) return;
    coverAsk = true;
    rlWindow()
      .running()
      .then((/** @type {any} */ r) => {
        coverAsk = false;
        if (r === true && coverSince) coverSeen = true;
      })
      .catch(() => (coverAsk = false));
  }
  function tick() {
    const link = bm();
    const now = Date.now();
    const s = (link && typeof link.status === "function" && link.status()) || {};
    const rl = rlWindow();
    const closed = !s.alive && !!rl && typeof rl.closed === "function" && rl.closed();
    if (updating() && !s.alive) {
      // Rocket League waits for the update: nothing is late yet
      quietSince = now;
      if (coverSince) coverSince = now;
      return;
    }
    if (s.alive) (seen = true), (quietSince = 0);
    else if (!quietSince) quietSince = now;
    closedSince = closed ? closedSince || now : 0;
    look(s, now);
    // the menu runs badly on this PC: what took the time, for the log a user sends
    if (s.alive && s.slow && s.slow !== slowSaid) ctx.log.warn("the menu in Rocket League is slow: " + (slowSaid = String(s.slow).slice(0, 600)));
    if (asking) {
      // they closed it themselves: it opens again, now with the new plugin
      if (closed && now - closedSince >= 3000) again(rl);
      return;
    }
    if (seen && closed && now - closedSince >= LEFT_MS && !busy(s)) {
      ctx.log.info("Rocket League was closed: the hub in it ends too");
      seen = false;
      return host.electron.app.quit();
    }
    cover(s, now);
    if (typeof host.setSlow === "function") host.setSlow(!!s.alive && s.still === true);
    if (typeof host.tell === "function") host.tell(!s.alive && now - quietSince > (closed ? CLOSED_MS : STUCK_MS));
    if (!link || typeof link.status !== "function") return;
    // a match of ours is on: the plugin keeps the menu's "match found" up until the game stands (ingameCurtain)
    const st = ctx.game.state();
    const playing = !!(st && st.pendingMatch != null);
    if (told.playing && !playing) endedAt = now;
    if (s.alive && (playing !== told.playing || (playing && told.pid !== (s.pid || 0))) && link.send("ingame", { match: playing })) told = { playing, pid: s.pid || 0 };
    menuSince = s.alive && s.where === "menu" ? menuSince || now : 0;
    const drill = drilling();
    if (drilled && !drill) left = true;
    // something else has the game now, or our arena never went (a drill that did not start)
    if (left && (busy(s) || s.showroom === true)) left = false;
    drilled = drill;
    const what = next({ alive: !!s.alive, where: String(s.where), busy: busy(s), asked: now - askedAt < 60000 && now - endedAt >= PODIUM_MS && !searchesInGame(), menuFor: menuSince ? now - menuSince : 0, sentFor: now - sentAt, fresh: !!s.pid && s.pid === pid && (s.ingame !== false || now - sentAt < 8000), first: !!s.pid && s.pid !== pid && !told.playing, left });
    if (what !== "scene") return;
    const last = arena || ARENAS[Math.floor(Math.random() * ARENAS.length)];
    const map = arenaAfter(String(ctx.settings.get("arena")), last);
    const o = sceneNow(map);
    if (!link.send("ingame", shot ? { ...o, ...shotOf(shot, map), t: undefined } : o)) return;
    arena = map;
    ctx.events.emit("ingame:scene", { arena: map });
    ctx.log.info(`the hub shows in Rocket League (${arena}, from: ${s.where})`);
    sentAt = now;
    askedAt = 0;
    left = false;
    pid = s.pid || 0;
  }

  host.on.show = () => {
    askedAt = Date.now();
  };
  // a match hosted for friends that is not the career's (the squad's training on the pitch) ends without the game asking
  // for the hub: the player stood in plain free play. In a series the next game keeps it busy, nothing shows then.
  const back = () => (endedAt = askedAt = Date.now());
  ctx.events.on("coop:result", back);
  ctx.events.on("coop:failed", back);
  host.on.open = () => {
    const rl = rlWindow();
    if (quietSince) quietSince = Date.now(); // it gets its time again
    if (rl && typeof rl.open === "function") rl.open();
    if (rl && typeof rl.toGame === "function" && !quietSince) rl.toGame("BoostHub was started again");
  };
  // this menu lives in Rocket League: it opens with the hub, whatever "Open with the hub" says
  const opening = setTimeout(() => host.on.open && host.on.open(), 2500);
  if (opening && typeof opening.unref === "function") opening.unref();
  host.on.window = () => {
    ctx.settings.set("menu", "window");
    const { app } = host.electron;
    app.relaunch();
    app.quit();
  };
  // the pictures cannot stay on the graphics card after all: the same menu once more, drawn the other way
  host.on.again = () => {
    ctx.log.info("the hub starts once more: its pictures go another way");
    const { app } = host.electron;
    app.relaunch();
    app.quit();
  };
  let slowSaid = "";
  const offArena = ctx.settings.onChange((/** @type {any} */ e) => {
    if (e && e.key === "still" && bm()) bm().send("ingame", { still: String(ctx.settings.get("still")) });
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
    if (files) files.stop();
    clearInterval(timer);
    clearTimeout(opening);
    if (typeof offArena === "function") offArena();
    host.on.show = host.on.open = host.on.window = host.on.free = host.on.restart = host.on.again = host.on.skip = null;
    clearInterval(saying);
    clearTimeout(covering);
    if (coverSince) uncover();
    const link = bm();
    // Rocket League stays open: its own menu back
    if (link) link.send("ingame", { on: false });
  };
};
