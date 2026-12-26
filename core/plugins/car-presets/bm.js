"use strict";

/**
 * Car presets (main process): Rocket League itself, through BoostHub's own BakkesMod plugin.
 *
 *  - installs the plugin into BakkesMod while Rocket League is closed (bm-install.js), or takes it out again
 *    when "Editor in Rocket League" is switched off
 *  - reads the game's item list the plugin writes (bm-items.js): exact pictures, every item
 *  - live: what you look at in the hub's editor shows on your real car in freeplay
 *  - "Edit in game": opens the editor inside Rocket League; presets saved there come back into the career
 *  - makes the item pictures the in-game editor shows (thumbs-worker.js, in the background)
 *
 * Files only (bm-link.js): no RCON, no ports. The plugin reads its inbox about 5 times a second.
 */

const fs = require("fs");
const path = require("path");
const link = require("./bm-link");
const bmItems = require("./bm-items");
const bmInstall = require("./bm-install");
const model = require("./model");
const matchBinds = require("./match-binds");
const rlKeys = require("./rl-keys");
const notices = require("./notices");
const board = require("./board");
const { boardPictures } = require("./board-picture");

/** commands that belong to one match (payload.match): sent again when Rocket League restarted before it */
const FOR_MATCH = new Set(["board", "match-length", "forfeit-profile", "team-names", "bot-names", "board-names", "game-menu", "match-look", "title-fx"]);

/**
 * @param {any} ctx the plugin's ctx
 * @param {{ game: Function, call: Function, isCareer: Function, dataOf: Function, setData: Function, view: Function,
 *           cookedDir: Function, packageKey: Function, cat: Function }} api main.js's helpers
 */
module.exports = function bakkes(ctx, api) {
  const log = ctx.log;
  const { game, call, isCareer, dataOf, setData, view, cookedDir, packageKey, cat } = api;
  const DLL_SRC = path.join(__dirname, "bakkesmod", bmInstall.DLL);
  const enabled = () => ctx.settings.get("inGame") !== false;
  const liveAllowed = () => enabled() && ctx.settings.get("live") !== false;
  const timers = [];
  const every = (ms, fn) => {
    const t = setInterval(() => {
      try {
        fn();
      } catch (e) {
        log.warn("BakkesMod link:", e);
      }
    }, ms);
    if (t.unref) t.unref();
    timers.push(t);
  };

  function bmDir() {
    const d = call("bmDir");
    return typeof d === "string" && d ? d : null;
  }
  function files() {
    const d = bmDir();
    return d ? link.paths(d) : null;
  }
  function installed() {
    const d = bmDir();
    if (!d) return { bm: false, dll: false, line: false, same: false };
    return bmInstall.state({ bmDir: d, dll: DLL_SRC });
  }
  const lang = () => (String(ctx.game.language() || "").toLowerCase().startsWith("de") ? "de" : "en");
  const careerKey = () => String(game("saveId") || "");
  const careerName = () => String(game("saveName") || game("saveId") || "");

  // ---------------------------------------------------------------- the game's item list (items.json)

  let itemsIdx = null;
  let itemsStamp = "";
  let itemsChecked = 0;
  /** the index of items.json, read again when the file changes (looked at every 2 s at most) */
  function items() {
    const now = Date.now();
    if (now - itemsChecked < 2000) return itemsIdx;
    itemsChecked = now;
    const f = files();
    if (!f) return itemsIdx;
    let st = null;
    try {
      st = fs.statSync(f.items);
    } catch (e) {
      st = null;
    }
    const stamp = st ? `${st.size}:${st.mtimeMs}` : "";
    if (stamp === itemsStamp) return itemsIdx;
    itemsStamp = stamp;
    const j = st ? bmItems.read(f.items) : null;
    itemsIdx = j ? bmItems.index(j) : null;
    if (itemsIdx) log.info(`the game's item list: ${itemsIdx.count} products (from our BakkesMod plugin)`);
    merged = null;
    if (api.onItems) api.onItems(itemsIdx);
    return itemsIdx;
  }

  let merged = null;
  let mergedFrom = null;
  /** the hub's lists with what only the game's list knows */
  function lists(hubLists) {
    const idx = items();
    if (!idx) return hubLists;
    if (merged && mergedFrom === hubLists) return merged;
    const m = bmItems.merge(hubLists, idx);
    if (m.added) log.info(`${m.added} item(s) the hub's list does not know were added from the game's list`);
    merged = m.lists;
    mergedFrom = hubLists;
    return merged;
  }
  let finderFor = null;
  let finderLists = null;
  /** an item only the game's list knows: [id, name, body?] */
  function find(list, id) {
    const idx = items();
    if (!idx) return null;
    if (!finderFor || finderLists !== idx) {
      finderFor = bmItems.finder(idx.lists);
      finderLists = idx;
    }
    return finderFor(list, id);
  }
  /** the items Rocket League itself has no paints for (its own list says so); none while that list is not there */
  const unpaintable = () => {
    const idx = items();
    const out = [];
    if (idx) for (const [id, p] of idx.byId) if (p && p.paintable === false && bmItems.listed(p)) out.push(id);
    return out;
  };
  /** items of the hub's list this Rocket League does not have (the consoles' own cars) */
  const absent = (hub) => bmItems.absent(hub, items());
  /** the folder of the pictures the editor in Rocket League shows, or null */
  const thumbsDir = () => {
    const f = files();
    return f ? f.thumbs : null;
  };
  /** the exact picture package of an item, or null */
  const thumbOf = (id) => {
    const idx = items();
    return idx ? idx.thumb(id) : null;
  };

  // ---------------------------------------------------------------- installing the plugin

  let saidInstall = "";
  const sayOnce = (msg) => {
    if (msg !== saidInstall) log.info(msg);
    saidInstall = msg;
  };

  async function rlRunning() {
    const fn = game("isProcessRunning");
    if (typeof fn !== "function") return null;
    try {
      const r = await fn("RocketLeague.exe", { unknownOnError: true });
      return r === true ? true : r === false ? false : null;
    } catch (e) {
      return null;
    }
  }

  let installing = false;
  /** since when the plugin in Rocket League answers: one that has just started is not swapped yet (it still has calls waiting) */
  let aliveSince = 0;
  /** the last install attempt, for the setup wizard: { ok, changed, why, at } */
  let lastInstall = null;
  async function ensureInstalled() {
    if (installing) return;
    const dir = bmDir();
    if (!dir) return;
    const st = installed();
    if (!st.bm) return sayOnce("BakkesMod plugin: BakkesMod was not found yet");
    const want = enabled();
    if (want && !fs.existsSync(DLL_SRC)) return sayOnce(`BakkesMod plugin: ${DLL_SRC} is missing (build it with scripts\\build-bakkesmod.cmd)`);
    const needed = want ? !st.same || !st.line : st.dll || st.line;
    if (!needed) return;
    const f = files();
    const live = f ? link.readStatus(f) : { alive: false };
    if (!live.alive) aliveSince = 0;
    else if (!aliveSince) aliveSince = Date.now();
    if (want && live.alive && Date.now() - aliveSince < 8000) {
      const again = setTimeout(() => ensureInstalled(), 9000);
      if (again.unref) again.unref();
      return sayOnce("BakkesMod plugin: the new version goes in in a moment (Rocket League has just started)");
    }
    if (live.alive || (want && (await rlRunning()) === true)) {
      // Rocket League runs (and with Keep RL Open it never closes): swap the DLL now, in the menu, never in a match
      if (!want) return sayOnce("BakkesMod plugin: waiting until Rocket League is closed to remove it");
      const where = live.alive ? String(live.where || "") : "menu";
      const coop = live.coop && live.coop.phase && !["failed", "stopped", "done", ""].includes(String(live.coop.phase));
      if (!["menu", "freeplay", "training"].includes(where) || coop) return sayOnce(`BakkesMod plugin: the new version goes in after this match (${where || "?"})`);
      const send = game("rconSend");
      if (typeof send !== "function") return sayOnce("BakkesMod plugin: waiting until Rocket League is closed to install it");
      installing = true;
      try {
        const r = await bmInstall.hotSwap({ bmDir: dir, dll: DLL_SRC, send: (cmds) => send(cmds, 3000) });
        lastInstall = { ok: r.ok, changed: r.changed, why: r.why || null, at: Date.now(), hot: true };
        if (r.ok && r.changed) {
          saidInstall = "";
          log.info(`BakkesMod plugin updated while Rocket League runs: ${r.actions.join("; ")}`);
        } else if (!r.ok) sayOnce(`BakkesMod plugin not updated yet (Rocket League runs): ${r.why} (${r.actions.join("; ") || "nothing done"})`);
      } catch (e) {
        lastInstall = { ok: false, changed: false, why: String((e && e.message) || e), at: Date.now(), hot: true };
        log.warn("BakkesMod plugin (while Rocket League runs): " + ((e && e.message) || e));
      } finally {
        installing = false;
      }
      return;
    }
    installing = true;
    try {
      const running = await rlRunning();
      const r = want ? bmInstall.install({ bmDir: dir, dll: DLL_SRC, running }) : bmInstall.uninstall({ bmDir: dir, running });
      lastInstall = { ok: r.ok, changed: r.changed, why: r.why || null, at: Date.now() };
      if (r.ok && r.changed) {
        saidInstall = "";
        log.info(`BakkesMod plugin ${want ? "installed" : "removed"}: ${r.actions.join("; ")}`);
      } else if (!r.ok) sayOnce(`BakkesMod plugin not ${want ? "installed" : "removed"} yet: ${r.why}`);
    } catch (e) {
      lastInstall = { ok: false, changed: false, why: String((e && e.message) || e), at: Date.now() };
      log.warn("BakkesMod plugin: " + ((e && e.message) || e));
    } finally {
      installing = false;
    }
  }

  // the setup wizard looks at the install and starts it now (same rules: only while Rocket League is closed)
  const bmPluginState = () => ({ ...installed(), dir: bmDir(), enabled: enabled(), shipped: fs.existsSync(DLL_SRC), alive: !!status().alive, last: lastInstall });
  // your career picture as a file Rocket League can load (ranked's end screen uses it too)
  const pictures = boardPictures({ win: () => ctx.game.get("main", "win"), warn: (m, e) => log.warn(m, e) });
  if (ctx.services && typeof ctx.services.provide === "function") {
    ctx.services.provide("board-picture", pictures);
    ctx.services.provide("bm-plugin", {
      state: bmPluginState,
      /** the user's "our menu in Rocket League" setting (co-op sends the menu itself and must honour it) */
      gameMenuOn: () => ctx.settings.get("gameMenu") !== false,
      async installNow() {
        if (enabled()) await ensureInstalled();
        return bmPluginState();
      },
      /** a command for our BakkesMod plugin (one of bm-link's COMMANDS); false when the plugin is off or not there.
       *  Rocket League need not run: the plugin reads it when it starts. */
      send(cmd, payload) {
        const f = files();
        if (!f || !enabled() || !installed().dll) return false;
        const p = payload || {};
        if (FOR_MATCH.has(cmd) && p.match != null) sendForMatch(f, cmd, p, p.match);
        else link.send(f, cmd, p);
        return true;
      },
      /** the scoreboard, team names and menu of a career fixture, as at a match start: co-op's games together go
       *  around the game's own start (no exportLocker), so every game of a series sends it here (the series count) */
      sendBoard(fixtureId) {
        sendBoard(null, fixtureId);
        return true;
      },
      /** your equipped preset for a match together that this PC hosts (co-op: no exportLocker there either);
       *  fx: the career fixture, or nothing (ranked, training) */
      wearPreset(fx) {
        api.wearTogether(fx || null);
        return true;
      },
      /** a ranked match together (ranked's coop.js): its board here and for the friends, m: { mode, rank, opp,
       *  clans }; false when the plugin is off or not there */
      sendRankedBoard: (m) => sendRankedBoard(m),
      /** co-op host: the board of the match just started, for the friends ({ profile, logos, at }; null: none) */
      sharedBoard: () => (shared && Date.now() - shared.at < SHARED_MS ? { profile: shared.profile, logos: shared.logos, people: board.people(shared.people), at: shared.at } : null),
      /** co-op friend: the host's shared board in this Rocket League (false: off here, or nothing to draw) */
      showHostBoard: (s) => showHostBoard(s),
      /** the plugin's status.json as read now ({ alive, where, coop, ... }; { alive: false } without the plugin) */
      status() {
        const f = files();
        return f && enabled() && installed().dll ? link.readStatus(f) : { alive: false, where: "none" };
      },
      /** the link's folder (data\rlcareercore) for a writer outside the core (the bots' relay writes "bot-chat"
       *  commands into its to-game\ itself, many a second); null when the plugin is off or not there */
      linkDir() {
        const f = files();
        return f && enabled() && installed().dll ? f.dir : null;
      },
    });
  }

  // ---------------------------------------------------------------- the career's presets for the game

  let published = "";
  /** presets.json: the editor in the game starts from these (also when it is opened with a key there) */
  function publish(state) {
    const f = files();
    if (!f || !isCareer(state) || !installed().dll) return;
    const d = dataOf(state);
    const body = { career: careerKey(), careerName: careerName(), lang: lang(), active: d.active, presets: d.presets };
    const text = JSON.stringify(body);
    if (text === published) return;
    try {
      link.writePresets(f, body);
      published = text;
      if (link.readStatus(f).alive) link.send(f, "presets", {});
    } catch (e) {
      log.warn("presets.json not written: " + ((e && e.message) || e));
    }
  }

  // ---------------------------------------------------------------- events from the game

  function pending() {
    const d = ctx.data.get();
    if (!Array.isArray(d.bmPending)) d.bmPending = [];
    return d.bmPending;
  }

  /** a preset saved in the editor inside Rocket League: into its career */
  function importSaved(ev, state) {
    const preset = ev && ev.preset && typeof ev.preset === "object" ? ev.preset : null;
    if (!preset) return false;
    const d = JSON.parse(JSON.stringify(dataOf(state)));
    let i = Number.isInteger(ev.index) ? ev.index : -1;
    if (i >= 0 && i < d.presets.length) d.presets[i] = preset;
    else if (d.presets.length < model.MAX_PRESETS) {
      d.presets.push(preset);
      i = d.presets.length - 1;
    } else {
      i = 0;
      d.presets[0] = preset;
    }
    d.active = i; // what was built in the game is what you drive
    setData(state, d);
    const name = (dataOf(state).presets[i] || {}).name || "";
    log.info(`preset "${name}" was saved in Rocket League (slot ${i + 1})`);
    ctx.ui.push("bm", { kind: "saved", index: i, name, view: view(state) });
    return true;
  }

  function onEvent(ev) {
    if (ev.event === "saved") {
      const state = ctx.game.state();
      const mine = isCareer(state) && (!ev.career || ev.career === careerKey());
      if (mine) importSaved(ev, state);
      else {
        // another career (or none loaded): kept until that career is loaded
        const list = pending();
        list.push(ev);
        while (list.length > 20) list.shift();
        ctx.data.save();
        log.info(`a preset saved in Rocket League waits for its career "${ev.careerName || ev.career || "?"}"`);
      }
    } else if (ev.event === "closed") ctx.ui.push("bm", { kind: "closed", saved: !!ev.saved });
    else if (ev.event === "thumbs") want(Array.isArray(ev.want) ? ev.want : []);
    else if (ev.event === "game-thumbs") gamePictures(ev);
    else if (ev.event === "items") {
      itemsChecked = 0;
      items();
      feed(true);
    } else if (ev.event === "refused") ctx.ui.push("bm", { kind: "refused", why: ev.why || "" });
    else if (ev.event === "forfeit") {
      // a bot team gave up in the hub's match (the ranked plugin listens); passed on as it came
      const score = Array.isArray(ev.score) ? ev.score.slice(0, 2).map((n) => Number(n) || 0) : [0, 0];
      const team = ev.team === "blue" || ev.team === "orange" ? ev.team : "";
      log.info(`Rocket League: ${team || "?"} gave up in match ${ev.match} at ${score[0]}:${score[1]}`);
      ctx.events.emit("bm:forfeit", { match: ev.match, team, score, elapsed: Number(ev.elapsed) || 0 });
    } else if (ev.event === "stream-score") {
      // the score of the hub's match while the user streams (the Social Hub's chat reacts to it); the user's team first
      const n = (x) => Math.max(0, Math.min(99, Math.round(Number(x) || 0)));
      ctx.events.emit("bm:stream-score", { my: n(ev.my), their: n(ev.their), ot: !!ev.ot, ended: !!ev.ended, start: !!ev.start, guest: !!ev.guest });
    } else if (ev.event === "coop-result") {
      // the co-op match this game hosted has ended (the coop plugin counts it): passed on as it came
      const n = (x) => Math.max(0, Math.min(99, Math.round(Number(x) || 0)));
      const players = (Array.isArray(ev.players) ? ev.players : []).slice(0, 8).map((p) => ({ name: String((p && p.name) || "").slice(0, 40), team: p && p.team === 1 ? 1 : 0, bot: !!(p && p.bot), score: Math.max(0, Math.min(9999, Math.round(Number(p && p.score) || 0))), goals: n(p && p.goals), assists: n(p && p.assists), saves: n(p && p.saves), shots: n(p && p.shots) }));
      log.info(`Rocket League: co-op match ${ev.match} ended ${n(ev.blue)}:${n(ev.orange)}${ev.overtime ? " OT" : ""}`);
      ctx.events.emit("bm:coop-result", { match: ev.match, blue: n(ev.blue), orange: n(ev.orange), overtime: !!ev.overtime, players });
    } else if (ev.event === "game-menu") {
      // our menu in Rocket League: "Back to the hub" (keep-rl-open brings the hub up)
      ctx.events.emit("bm:game-menu", { action: String(ev.action || "") });
    } else if (ev.event === "next-match") {
      // the user held the key after a ranked match: search again (the ranked plugin queues the same mode)
      const mode = Number(ev.mode);
      ctx.events.emit("bm:next-match", { action: ev.action === "queue" ? "queue" : String(ev.action || ""), mode: mode >= 1 && mode <= 3 ? mode : 0 });
    } else if (ev.event === "match-report") {
      // the match report (any match played in the game): every player's numbers and the user's heatmap, checked
      const n = (x, max) => Math.max(0, Math.min(max, Math.round(Number(x) || 0)));
      const players = (Array.isArray(ev.players) ? ev.players : []).slice(0, 8).map((p) => ({ name: String((p && p.name) || "").slice(0, 40), team: p && p.team === 1 ? 1 : 0, bot: !!(p && p.bot), you: !!(p && p.you), score: n(p && p.score, 9999), goals: n(p && p.goals, 99), assists: n(p && p.assists, 99), saves: n(p && p.saves, 99), shots: n(p && p.shots, 99) }));
      const h = ev.heat && typeof ev.heat === "object" ? ev.heat : {};
      const cols = n(h.cols, 64), rows = n(h.rows, 64);
      const grid = Array.isArray(h.grid) && h.grid.length === cols * rows ? h.grid.map((x) => n(x, 1e6)) : [];
      const heat = { cols, rows, grid, samples: n(h.samples, 1e6), avgSpeed: n(h.avgSpeed, 3000), supersonicPct: n(h.supersonicPct, 100), groundPct: n(h.groundPct, 100), airPct: n(h.airPct, 100), boostAvg: Number(h.boostAvg) >= 0 ? n(h.boostAvg, 100) : null, thirds: (Array.isArray(h.thirds) ? h.thirds : []).slice(0, 3).map((x) => n(x, 100)) };
      const score = Array.isArray(ev.score) ? [n(ev.score[0], 99), n(ev.score[1], 99)] : [0, 0];
      const goals = (Array.isArray(ev.goals) ? ev.goals : []).slice(0, 60).map((g) => ({ team: g && g.team === 1 ? 1 : 0, t: n(g && g.t, 36000) }));
      ctx.events.emit("bm:match-report", { team: ev.team === 1 ? 1 : 0, score, overtime: !!ev.overtime, online: !!ev.online, hub: !!ev.hub, players, heat, goals, at: Date.now() });
    } else if (ev.event === "match-event") {
      // a moment of the hub's offline match as it happens (kickoff, goal, save, demo, clock, overtime, end): the
      // commentator plugin checks and calls it (its README.md has the fields); passed on as it came
      ctx.events.emit("bm:match-event", { ...ev, at: Date.now() });
    } else if (ev.event === "kickoff-released") {
      // the held first kickoff of the hub's match goes on: a key or button ("input"), the "timeout", or "failed"
      const how = typeof ev.how === "string" ? ev.how : "";
      log.info(`Rocket League: the first kickoff of match ${ev.match} goes on (${how || "?"})`);
      ctx.events.emit("bm:kickoff-released", { match: ev.match, how });
    }
  }

  function poll() {
    const f = files();
    if (!f || !fs.existsSync(f.outbox)) return;
    for (const ev of link.takeEvents(f)) {
      try {
        onEvent(ev);
      } catch (e) {
        log.warn(`event "${ev.event}" from Rocket League failed:`, e);
      }
    }
  }

  ctx.events.on("game:career-loaded", ({ state }) => {
    try {
      const list = pending();
      const mine = list.filter((ev) => ev.career === careerKey());
      if (mine.length) {
        ctx.data.get().bmPending = list.filter((ev) => !mine.includes(ev));
        for (const ev of mine) importSaved(ev, state);
        ctx.data.save();
      }
      publish(state);
    } catch (e) {
      log.warn("presets from Rocket League:", e);
    }
    try {
      // ready before the first match
      const f = files();
      const img = f && userPicture(state);
      if (img) pictures.file(boardDir(f), img);
    } catch (e) {
      log.warn("your picture for Rocket League:", e);
    }
  });

  // ---------------------------------------------------------------- live and the editor in the game

  let lastPreview = null;
  function status() {
    const f = files();
    return f ? link.readStatus(f) : { alive: false, where: "none" };
  }

  /**
   * The preset of the coming match as its item mod code ("" = your own car): our plugin puts it on the car as well.
   * BakkesMod's item mod (the base game's locker) brings decal, wheels and paints, but no longer the car's body, so
   * a Fennec preset drove as your own Octane. The command waits in the inbox when Rocket League starts only now, and
   * goes out again when Rocket League is restarted for that match (matchId: the pending career match, if it is one).
   */
  function matchLook(code, matchId) {
    const f = files();
    if (!f || !enabled() || !installed().dll) return;
    const p = { code: typeof code === "string" ? code : "" };
    if (matchId != null) sendForMatch(f, "match-look", p, matchId);
    else link.send(f, "match-look", p);
  }

  /** Rocket League stood still (freeze.txt, bakkesmod/src/freeze.h): where, into our log, which is what users send */
  function freezeLog() {
    const f = files();
    const file = f && path.join(f.dir, "freeze.txt");
    if (!file || !fs.existsSync(file) || Date.now() - fs.statSync(file).mtimeMs < 1500) return; // being written
    const text = fs.readFileSync(file, "utf8").replace(/\s+/g, " ").trim().slice(0, 400);
    fs.renameSync(file, path.join(f.dir, "freeze-last.txt"));
    if (text) log.warn(`${text} (the picture of its threads: ${path.join(f.dir, "freeze.dmp")})`);
  }

  /**
   * The active preset for free play (freeLook in the plugin): it wears it in every arena, with no garage open. The
   * plugin says in its status which look it has; another one (a change, a restart, a new plugin) and it gets ours. An
   * older plugin says nothing and is left alone.
   */
  let freeAt = 0;
  function freeLook() {
    const f = files();
    if (!f || !enabled()) return;
    const st = link.readStatus(f);
    if (!st.alive || typeof st.look !== "string" || !["menu", "freeplay"].includes(st.where)) return;
    const now = Date.now();
    if (now - freeAt < 900) return; // the last one is still on its way
    const code = api.freeCode();
    if (code === st.look) return;
    freeAt = now;
    link.send(f, "free-look", { code });
  }

  /** stop the live look before a career match (the hub's Locker owns the item mod then); waits up to 1.5 s */
  async function stopForMatch() {
    const f = files();
    if (!f) return;
    const st = link.readStatus(f);
    if (!st.alive || !((st.live && st.live.on) || (st.editor && st.editor.open))) return;
    if (lastPreview) fs.rmSync(lastPreview, { force: true });
    lastPreview = null;
    link.send(f, "stop", { reason: "career match" });
    if (st.editor && st.editor.open) link.send(f, "close", {});
    const until = Date.now() + 1500;
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 100));
      const now = link.readStatus(f);
      if (!now.alive || !(now.live && now.live.on)) return;
    }
    log.warn("the live look in Rocket League did not confirm its stop before the match");
  }
  /** is a live look or the in-game editor on (then the match start waits for stopForMatch) */
  function busy() {
    const st = status();
    return !!(st.alive && ((st.live && st.live.on) || (st.editor && st.editor.open)));
  }

  ctx.events.on("game:match-starting", (e) => {
    if (busy()) stopForMatch().catch(() => {});
    try {
      sendBoard(e && e.state, e && Array.isArray(e.args) ? e.args[0] : undefined);
    } catch (err) {
      log.warn("scoreboard:", err);
    }
  });

  // ---------------------------------------------------------------- the scoreboard at the top of the match (board.js)

  /** the game's logo folders (inside its app.asar: Electron reads them like folders) */
  function logoDirs() {
    const src = ctx.game.get && ctx.game.get("main", "LOGO_SRC");
    if (typeof src !== "string" || !src) return [];
    return [src, path.resolve(src, "..", "..", "renderer", "logos")];
  }
  /** copies a team's logo next to the plugin's data (data\rlcareercore\board\), once; false when there is none */
  function exportLogo(f, file, name) {
    if (fs.existsSync(path.join(f.dir, "board", name))) return true;
    // a picture of the game's world editor ("custom:<key>": the clubs of World plus and their drawn crests, own clubs):
    // the game keeps it as a PNG in its art folder
    if (/^custom:[A-Za-z0-9_-]{1,80}$/.test(String(file))) {
      try {
        const w = ctx.game.get && ctx.game.get("main", "worlds");
        const store = typeof w === "function" ? w() : null;
        const src = store && typeof store.artFile === "function" ? store.artFile(String(file).slice(7)) : null;
        return !!(src && fs.existsSync(src) && exportFile(f, src, name));
      } catch (e) {
        return false;
      }
    }
    if (!/\.(png|jpe?g)$/i.test(String(file))) return false;  // the plugin reads PNG and JPEG only
    for (const dir of logoDirs()) {
      const src = path.join(dir, path.basename(String(file)));
      if (fs.existsSync(src)) return exportFile(f, src, name);
    }
    return false;
  }
  /** copies one picture into data\rlcareercore\board\<name>, once */
  function exportFile(f, src, name) {
    const dst = path.join(f.dir, "board", name);
    if (fs.existsSync(dst)) return true;
    try {
      if (!fs.existsSync(src)) return false;
      const bytes = fs.readFileSync(src);
      if (bytes.length > 4 * 1024 * 1024) return false;
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const tmp = dst + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, dst);
      return true;
    } catch (e) {
      log.warn(`scoreboard: picture ${path.basename(src)} not copied:`, e.message || e);
      return false;
    }
  }
  /** a rank emblem of the core's pictures ("rl/champion-1" -> core/assets/ranks/rl/champion-1.png) */
  const rankFile = (icon) => path.join(__dirname, "..", "..", "assets", "ranks", ...String(icon).split("/")) + ".png";
  // ---------------------------------------------------------------- commands for the match being started

  /** The commands that belong to one match (the scoreboard, the match length). The hub may restart Rocket League
   *  after they went out (a new arena poster): the old game can read and take them just before it is closed, and
   *  the new one would start the match without them. So they are kept while that match is pending and sent again
   *  when the plugin answers from another game process. */
  const forMatch = new Map(); // cmd -> { payload, match, pid, at }
  const FOR_MATCH_MS = 30 * 60 * 1000;
  let namesSent = "";
  /** one of the game's league functions (teamById, userSideId, ...), or null */
  const leagueFn = (n) => {
    try {
      const fn = ctx.game.get("league", n);
      return typeof fn === "function" ? fn : null;
    } catch (e) {
      return null;
    }
  };
  /** the team names on Rocket League's own scoreboard (board.teamNames): clubs in a club fixture, else blue/orange */
  function sendTeamNames(f, st, fixtureId, clans) {
    if (ctx.settings.get("teamNames") === false) return;
    const p = board.teamNames(st, fixtureId, { lang: lang(), userSideId: leagueFn("userSideId") });
    for (const side of ["blue","orange"]) if (clans?.[side].name) p[side] = clans[side].name;
    const sig = JSON.stringify(p);
    if (sig === namesSent) return;
    namesSent = sig;
    if (p.match != null) sendForMatch(f, "team-names", p, p.match);
    else link.send(f, "team-names", p);
  }
  let mmrSent = "";
  /** everybody's MMR in front of the names on the Tab scoreboard (board.boardNames). Sent for every match, also with
   *  an empty list: the names of the last one must not stay for a career match */
  function sendBoardNames(f, people, match) {
    const p = { list: board.boardNames(people, ctx.settings.get("boardMmr")), ...(match != null && Number.isFinite(Number(match)) ? { match: Number(match) } : {}) };
    const sig = JSON.stringify(p);
    if (sig === mmrSent) return;
    mmrSent = sig;
    if (p.match) sendForMatch(f, "board-names", p, p.match);
    else link.send(f, "board-names", p);
  }
  /** who plays this fixture, with their MMR: ranked's, or the Road to Pro's 6Mans and cups; [] for a club's match */
  function boardPeople(st, fixtureId) {
    const fx = st && Array.isArray(st.fixtures) ? st.fixtures.find((x) => x && x.id === Number(fixtureId)) : null;
    if (!fx) return [];
    const id = fx.rlcRanked ? "ranked" : fx.rlcSixMans || fx.rlcRoadCup ? "road-to-pro" : null;
    const svc = id && ctx.services?.has?.(id) ? ctx.services.get(id) : null;
    try {
      return (svc && typeof svc.boardPeople === "function" && svc.boardPeople(st, fx)) || [];
    } catch (e) {
      log.warn("MMR on the scoreboard:", e);
      return [];
    }
  }
  let botsSent = "";
  /**
   * The names of the bots per side (board.botNames): without community bots RL Career Hub hands its plugin one list of
   * names and the bots get them in Rocket League's order, mixing the teams; our plugin puts the right one on each.
   */
  function sendBotNames(f, st, fixtureId, clans) {
    const lg = (n) => {
      try {
        const fn = ctx.game.get("league", n);
        return typeof fn === "function" ? fn : null;
      } catch (e) {
        return null;
      }
    };
    const p = board.botNames(st, fixtureId, { sideLineup: lg("sideLineup"), userSideId: lg("userSideId"), teamById: lg("teamById"), lineupFor: lg("lineupFor"), playerById: lg("playerById") });
    if (!p) return;
    if (clans) {
      const clean = n => String(n).replace(/[;"]/g," ").trim();
      p.mine = clans.blue.gameNames.slice(1).map(clean);
      p.theirs = clans.orange.gameNames.map(clean);
    }
    const sig = JSON.stringify(p);
    if (sig === botsSent) return;
    botsSent = sig;
    sendForMatch(f, "bot-names", p, p.match);
  }
  function sendForMatch(f, cmd, payload, match) {
    const st = link.readStatus(f);
    link.send(f, cmd, payload);
    forMatch.set(cmd, { payload, match: Number(match), pid: st.alive && st.pid != null ? st.pid : null, at: Date.now() });
  }
  function resendForMatch() {
    if (!forMatch.size) return;
    const f = files();
    if (!f || !enabled()) return;
    const state = ctx.game.state();
    const pending = state && state.pendingMatch != null ? Number(state.pendingMatch) : null;
    const now = Date.now();
    for (const [cmd, s] of forMatch) {
      if (pending !== s.match || now - s.at > FOR_MATCH_MS) forMatch.delete(cmd);
    }
    if (!forMatch.size) return;
    const st = link.readStatus(f);
    if (!st.alive || st.pid == null) return;
    for (const [cmd, s] of forMatch) {
      if (s.pid === st.pid) continue;
      // sent while Rocket League was closed: the plugin read the waiting file when it started
      if (s.pid == null) {
        s.pid = st.pid;
        continue;
      }
      s.pid = st.pid;
      link.send(f, cmd, s.payload);
      log.info(`${cmd}: sent again, Rocket League was restarted for match ${s.match}`);
    }
  }

  let boardSent = "";
  // ---- co-op: the host's board for its friends (board.shareable / board.forFriend; the coop plugin carries it)
  let shared = null; // { profile, logos, at }: what this PC's last match gives its co-op friends
  const SHARED_MS = 15 * 60 * 1000;
  let fromHost = null; // { shared, at }: a host's board shown here while a logo of it is still being drawn
  const wantedSvgs = new Map(); // logo name -> the game's SVG file, for this window to draw (logoSvgs)
  /** a co-op host's board in this PC's Rocket League: the crests from this PC's own game copy (the same pictures),
   *  an SVG one drawn by the window first (the board goes out again once it is there). false: nothing sent. */
  function showHostBoard(sharedIn) {
    const f = files();
    if (!f || !enabled() || !installed().dll) return false;
    sendBoardNames(f, sharedIn && sharedIn.people, null);
    const b = board.forFriend(sharedIn, ctx.settings.get(board.SETTING));
    if (!b) return false;
    const p = b.profile;
    let missing = false;
    for (const side of ["blue", "orange"]) {
      const t = p[side];
      if (!t || !t.logo) continue;
      const src = b.logos.find((l) => l.name === t.logo);
      let ok = false;
      if (src && src.rank) ok = exportFile(f, rankFile(src.rank), t.logo);
      else if (src && /\.svg$/i.test(src.file)) {
        ok = fs.existsSync(path.join(f.dir, "board", t.logo));
        if (!ok) {
          wantedSvgs.set(t.logo, src.file);
          missing = true;
        }
      } else if (src) ok = exportLogo(f, src.file, t.logo);
      if (!ok) delete t.logo;
    }
    quietCareerPlus(f);
    fromHost = missing ? { shared: sharedIn, at: Date.now() } : null;
    if (missing) ctx.ui.push("bm", { kind: "logos" });
    link.send(f, "board", p);
    log.info(`scoreboard of the co-op host: ${p.design} (${p.blue ? p.blue.name : "?"} - ${p.orange ? p.orange.name : "?"})${missing ? ", a crest is being drawn" : ""}`);
    return true;
  }
  /** before each match and each game of a series (the hub plays a series in one go: the series count changes
   *  between games): the design and the teams to the plugin, also when Rocket League is not up yet (it waits) */
  /**
   * Our menu in Rocket League (the plugin's gamemenu.h): over the pause and the end of every hub match, with the
   * match's title, and "Search again" after a ranked match when ranked offers it (its "Next match from Rocket
   * League" setting). Off when the setting "gameMenu" is off.
   */
  let menuSent = "";
  /** the user's picture in the career: a data URL, a file or null */
  function userPicture(st) {
    const me = st && Array.isArray(st.players) ? st.players.find((x) => x && x.id === st.userPlayerId) : null;
    const name = me && typeof me.name === "string" ? me.name.trim() : "";
    const own = ctx.services && typeof ctx.services.has === "function" && ctx.services.has("career-portrait") ? ctx.services.get("career-portrait") : null;
    return (st && st.profile && st.profile.avatar) || (st && st.social && st.social.avatar) || (me && (me.avatar || me.photo)) || (own && name ? own.forPlayer(name) : null) || null;
  }
  const boardDir = (f) => path.join(f.root || f.dir || (f.inbox ? path.dirname(f.inbox) : ""), "board");
  let lastMenu = 0;
  function sendGameMenu(f, st, fixtureId, clans) {
    const match = ++lastMenu;
    const id = Number(fixtureId);
    const fx = st && Array.isArray(st.fixtures) && Number.isFinite(id) ? st.fixtures.find((x) => x && x.id === id) : null;
    const ev = fx && Array.isArray(st.events) ? st.events.find((e) => e && e.id === fx.eventId) : null;
    const ranked = !!(fx && fx.rlcRanked);
    const sixMans = !ranked && !!(fx && fx.rlcSixMans);
    const roadCup = !ranked && !sixMans && !!(fx && fx.rlcRoadCup);
    // a showmatch of the rivals plugin is its own fixture marked kickoff (like ranked's): not "Kick Off" in the menu
    const show = !ranked && !sixMans && !roadCup && !!(fx && fx.rlcShow);
    const rk = ctx.services && typeof ctx.services.has === "function" && ctx.services.has("ranked") ? ctx.services.get("ranked") : null;
    const rtp = ctx.services && typeof ctx.services.has === "function" && ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null;
    const de = lang() === "de";
    let title = "";
    if (ranked) title = `Ranked ${Number(fx.teamSize) || 2}v${Number(fx.teamSize) || 2}`;
    else if (sixMans) title = `RL6Mans · Rank ${fx.rlcSixMans.rank || "C"}`;
    else if (roadCup) title = String(fx.rlcRoadCup.eventTitle || (fx.rlcRoadCup.tier === "G" ? "Community Tournament" : `${fx.rlcRoadCup.tier}-Tier Cup`)).slice(0, 60);
    else if (show) title = "Showmatch 1v1";
    else if (ev) title = String(ev.name || ev.short || "").slice(0, 60);
    else if (fx && fx.kickoff) title = "Kick Off";
    const mePlayer = st && Array.isArray(st.players) ? st.players.find((x) => x && x.id === st.userPlayerId) : null;
    const playerName = mePlayer && typeof mePlayer.name === "string" ? mePlayer.name.trim().slice(0, 32) : "";
    let playerAvatar = "";
    try {
      const img = userPicture(st);
      // not ready yet (a WebP the hub's window turns into a PNG): the menu goes out again with it
      if (img) playerAvatar = pictures.file(boardDir(f), img, () => { if (match === lastMenu) sendGameMenu(f, st, fixtureId, clans); });
    } catch (e) {
      /* avatar export is optional */
    }
    const isProRoadCup = Boolean(roadCup && (fx.rlcRoadCup.official || fx.rlcRoadCup.ewc || fx.rlcRoadCup.tier === "A" || fx.rlcRoadCup.tier === "S"));
    const qcToken =
      (ranked && fx.rlcRanked.timeline) ||
      (sixMans && fx.rlcSixMans.timeline) ||
      (roadCup && !isProRoadCup && fx.rlcRoadCup.timeline) ||
      null;
    // For a series (6Mans, Road cups): keep kind="ranked" so bot Quick Chat stays enabled, but only attach the full-time Ranked report card
    // on a potential series-deciding game (match point or Bo1) so intermediate games transition cleanly to Game N+1!
    const roadBestOf = Math.max(1, Number(fx?.bestOf) || (sixMans ? 5 : 1));
    const canEnd = Math.max(Number(fx?.homeWins) || 0, Number(fx?.awayWins) || 0) >= Math.floor(roadBestOf / 2);
    const sixReport = sixMans && canEnd && rtp && typeof rtp.menuReport === "function" ? rtp.menuReport(st, fx) : undefined;
    const cupReport = roadCup && canEnd && rtp && typeof rtp.menuReport === "function" ? rtp.menuReport(st, fx) : undefined;
    const p = {
      on: ctx.settings.get("gameMenu") !== false,
      match: Number.isFinite(id) ? id : undefined,
      title,
      kind: ranked || sixMans || (roadCup && !isProRoadCup) ? "ranked" : roadCup ? "career" : show ? "showmatch" : ev ? "career" : fx && fx.kickoff ? "kickoff" : "match",
      matchKind: ranked || sixMans || (roadCup && !isProRoadCup) ? "ranked" : roadCup ? "career" : show ? "showmatch" : ev ? "career" : fx && fx.kickoff ? "kickoff" : "match",
      quick: qcToken ? rk?.quickChat?.(qcToken) : undefined,
      report: ranked && rk?.menuReport ? rk.menuReport(st, fx) : sixReport || cupReport || undefined,
      playerName: clans?.blue.gameNames[0] || playerName || undefined,
      clanNames: clans?.clanNames,
      clanScored: clans?.clanScored,
      clanChat: clans?.clanChat,
      playerAvatar: playerAvatar || undefined,
      // the menu inside Rocket League shows the result itself (plugin "ingame"): no end screen after the last game
      endMenu: /** @type {any} */ (globalThis).__rlcIngameHost && (ranked || (Number(fx?.homeWins) || 0) + (Number(fx?.awayWins) || 0) >= roadBestOf - 1) ? false : undefined,
      canSearch: ranked && !!(rk && typeof rk.nextOn === "function" && rk.nextOn()),
      lang: de ? "de" : "en",
    };
    // the user's card on the end screen: the club and the season (a ranked or 6Mans match shows the rank there itself)
    const mine = st && Array.isArray(st.teams) ? st.teams.find((t) => t && t.id === st.userTeamId) : null;
    if (sixMans) {
      p.sub = `RL6MANS · RANK ${fx.rlcSixMans.rank || "C"} · BO${fx.bestOf || 5}`;
      p.tag = "6M";
    } else if (roadCup) {
      const tierLabel = fx.rlcRoadCup.tier === "G" ? "COMMUNITY" : `${fx.rlcRoadCup.tier || "G"}-TIER`;
      p.sub = `${tierLabel} · ${String(fx.rlcRoadCup.stage || "BRACKET").toUpperCase()}`.slice(0, 60);
      p.tag = fx.rlcRoadCup.tier === "G" ? "CM" : String(fx.rlcRoadCup.tier || "G") + "T";
    } else if (mine && !ranked) {
      const season = Number(st.season) || 0;
      p.sub = [season ? `${de ? "Saison" : "Season"} ${season}` : "", String(mine.name || "")].filter(Boolean).join(" \u00b7 ").toUpperCase().slice(0, 60);
      p.tag = String(mine.tag || mine.short || "").toUpperCase().slice(0, 4);
    }
    // Include the series game number in the dedupe signature so Game 2/3/4/5 of a Bo5 ALWAYS re-send game-menu
    // (including Quick Chat config!) after Rocket League leaves Offline -> Menu between games (plugin.cpp wipes qc_!).
    const gameNo = fx && Array.isArray(fx.games) ? fx.games.length + 1 : 1;
    const sig = `${gameNo}:${JSON.stringify(p)}`;
    if (sig === menuSent) return;
    menuSent = sig;
    if (p.match != null) sendForMatch(f, "game-menu", p, p.match);
    else link.send(f, "game-menu", p);
  }

  /**
   * RL Career+ (another mod) leaves a BakkesMod plugin with a scoreboard of its own in Rocket League. Under ours it
   * showed as a second one (Super Shad's report). Its plugin reads its on/off from cp_broadcast\\meta.json; Career+
   * switches it off there itself when it closes and writes the file anew before each of its own matches, so off here
   * takes nothing from it. The same plugin renames the player to the name in career_name.txt (its own file): a name
   * left there from a Career+ career would show in ours, so it is emptied like Career+ does before its own launches.
   */
  function quietCareerPlus(f) {
    const dir = path.join(f.dir, "..", "rlcareermode");
    const nameFile = path.join(dir, "career_name.txt");
    try {
      if (fs.existsSync(nameFile) && fs.readFileSync(nameFile, "utf8").trim()) {
        fs.writeFileSync(nameFile, "\n", "utf8");
        log.info("RL Career+'s leftover player name is cleared for BoostHub's matches");
      }
    } catch (e) {
      log.warn("RL Career+'s leftover player name could not be cleared:", e);
    }
    const file = path.join(dir, "cp_broadcast", "meta.json");
    try {
      if (!fs.existsSync(file)) return;
      const meta = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!meta || typeof meta !== "object" || (meta.enabled === false && meta.postGameEnabled === false)) return;
      const tmp = `${file}.boosthub`;
      fs.writeFileSync(tmp, JSON.stringify({ ...meta, enabled: false, postGameEnabled: false, ver: Date.now() }, null, 2), "utf8");
      fs.renameSync(tmp, file);
      log.info("scoreboard: RL Career+'s own scoreboard in Rocket League is off for BoostHub's matches");
    } catch (e) {
      log.warn("RL Career+'s scoreboard could not be switched off:", e);
    }
  }
  function sendBoard(state, fixtureId) {
    const f = files();
    if (!f || !enabled() || !installed().dll) return;
    quietCareerPlus(f);
    const st = state || ctx.game.state();
    const ranked = ctx.services?.has?.("ranked") && ctx.services.get("ranked");
    const clans = ranked?.clanBoard?.(st,fixtureId);
    sendTeamNames(f, st, fixtureId, clans);
    sendBotNames(f, st, fixtureId, clans);
    const people = boardPeople(st, fixtureId);
    sendBoardNames(f, people, fixtureId);
    try {
      sendGameMenu(f, st, fixtureId, clans);
    } catch (e) {
      log.warn("game menu:", e);
    }
    // for the friends of a co-op match (the coop plugin hands it on): whatever this PC draws itself
    try {
      const sh = board.shareable(st, fixtureId, { lang: lang(), userSideId: leagueFn("userSideId") });
      shared = sh ? { ...sh, people, at: Date.now() } : null;
    } catch (e) {
      shared = null;
    }
    const p = board.profile(st, fixtureId, { setting: ctx.settings.get(board.SETTING), lang: lang(), userSideId: leagueFn("userSideId") });
    for (const side of ["blue","orange"]) if (clans?.[side].name && p?.[side]) {
      p[side].name = clans[side].name;
      p[side].tag = clans[side].tag;
    }
    if (p && p.ivory) ivoryFont(f);
    // the match start and the first game's locker both send: the same profile goes once
    const sig = JSON.stringify(p);
    if (sig === boardSent) return;
    boardSent = sig;
    const teams = st && Array.isArray(st.teams) ? st.teams : [];
    for (const side of ["blue", "orange"]) {
      const t = p[side];
      if (t && t.rankIcon) {
        // a ranked match: the rank emblem as the crest (from the core's pictures)
        const icon = t.rankIcon;
        delete t.rankIcon;
        if (t.logo && !exportFile(f, rankFile(icon), t.logo)) delete t.logo;
        continue;
      }
      if (!t || !t.logo) continue;
      const own = teams.find((x) => x && board.logoName(x.logo) === t.logo);
      if (!own || !exportLogo(f, own.logo, t.logo)) delete t.logo;
    }
    if (p.match != null) sendForMatch(f, "board", p, p.match);
    else link.send(f, "board", p);
    const game = p.series && p.series.bestOf > 1 ? `, game ${p.series.game} of ${p.series.bestOf}` : "";
    log.info(`scoreboard: ${p.design}${p.blue ? ` (${p.blue.name} - ${p.orange ? p.orange.name : "?"}${game})` : ""}`);
  }
  /** the Ivory design's font picture next to the board's logos (optional: the plugin falls back to its own font) */
  function ivoryFont(f) {
    try {
      const src = path.join(__dirname, "..", "..", "assets", "ranked", "postmatch", "IvorySaira.png");
      const bdir = path.join(f.root, "board");
      const dst = path.join(bdir, "IvorySaira.png");
      if (fs.existsSync(src) && !fs.existsSync(dst)) {
        fs.mkdirSync(bdir, { recursive: true });
        fs.copyFileSync(src, dst);
      }
    } catch (e) {
      /* font atlas optional: falls back to ImGui font */
    }
  }

  /**
   * The board of a ranked match played together (ranked's coop.js): it goes through the coop plugin's own start, not
   * the game's playMatch, and has no fixture, so sendBoard never ran for it and both PCs showed Rocket League's own
   * scoreboard (a tester's report). The ranked board from what ranked hands over, m: { mode, rank, opp } (rank parts
   * as in a fixture's rlcRanked), the clan-tag sides { blue: { name, tag }, orange } when they are one clan each, and
   * people: everybody with their MMR (board.people).
   * It is also what this PC shares, so the coop plugin's hostBoard hands it to the friends. false: nothing sent.
   */
  function sendRankedBoard(m) {
    const f = files();
    if (!f || !enabled() || !installed().dll || !m) return false;
    quietCareerPlus(f);
    // a stand-in fixture for board.profile's ranked branch (no club, no event: only the rank parts and the size)
    const fx = { id: 0, teamSize: Number(m.mode) || 2, bestOf: 1, games: [], rlcRanked: { rank: m.rank || null, opp: m.opp || null } };
    const st = { ...(ctx.game.state() || {}), fixtures: [fx] };
    const named = (p) => {
      for (const side of ["blue", "orange"]) {
        const c = m.clans && m.clans[side];
        if (c && c.name && p && p[side]) {
          p[side].name = String(c.name).slice(0, 64);
          if (c.tag) p[side].tag = String(c.tag).slice(0, 5);
        }
      }
      return p;
    };
    try {
      const sh = board.shareable(st, fx.id, { lang: lang() });
      shared = sh ? { ...sh, profile: named(sh.profile), people: m.people, at: Date.now() } : null;
    } catch (e) {
      shared = null;
    }
    sendBoardNames(f, m.people, null);
    const p = named(board.profile(st, fx.id, { setting: ctx.settings.get(board.SETTING), lang: lang() }));
    if (p.ivory) ivoryFont(f);
    for (const side of ["blue", "orange"]) {
      const t = p[side];
      if (!t || !t.rankIcon) continue;
      const icon = t.rankIcon;
      delete t.rankIcon;
      if (t.logo && !exportFile(f, rankFile(icon), t.logo)) delete t.logo;
    }
    // not kept as the last board: the next career match's sendBoard always goes out
    boardSent = "";
    link.send(f, "board", p);
    log.info(`scoreboard (ranked co-op): ${p.design}${p.round ? ` (${p.round})` : ""}`);
    return true;
  }

  // ---------------------------------------------------------------- SVG logos as PNG for the scoreboard
  // 95 of the game's teams have an SVG logo; the plugin reads PNG and JPEG only, so Rocket League showed their tag
  // ("M8" for Gentle Mates: slipz). The game window draws each SVG once into a PNG (it can, Node cannot) and hands it
  // here; it lands in data\rlcareercore\board\ under the name the board asks for, so exportLogo finds it.
  const SVG_MAX = 512 * 1024;
  const PNG_MAX = 2 * 1024 * 1024;
  /** the career's team logos that are SVG and have no PNG in the board folder yet: [{ file, name, svg }] */
  ctx.actions.register("logoSvgs", () => {
    const f = files();
    if (!f) return { ok: true, list: [] };
    const st = ctx.game.state();
    const teams = st && Array.isArray(st.teams) ? st.teams : [];
    const out = [];
    const seen = new Set();
    // a co-op host's crests first: its match is about to start here
    for (const [name, file] of wantedSvgs) {
      if (fs.existsSync(path.join(f.dir, "board", name))) {
        wantedSvgs.delete(name);
        continue;
      }
      for (const dir of logoDirs()) {
        const src = path.join(dir, path.basename(file));
        try {
          if (!fs.existsSync(src) || fs.statSync(src).size > SVG_MAX) continue;
          out.push({ file, name, svg: fs.readFileSync(src, "utf8") });
          seen.add(file);
          break;
        } catch (e) {
          /* the next folder */
        }
      }
    }
    for (const t of teams) {
      const file = t && typeof t.logo === "string" ? t.logo : "";
      if (!/\.svg$/i.test(file) || seen.has(file)) continue;
      seen.add(file);
      const name = board.logoName(file);
      if (!name || fs.existsSync(path.join(f.dir, "board", name))) continue;
      for (const dir of logoDirs()) {
        const src = path.join(dir, path.basename(file));
        try {
          if (!fs.existsSync(src) || fs.statSync(src).size > SVG_MAX) continue;
          out.push({ file, name, svg: fs.readFileSync(src, "utf8") });
          break;
        } catch (e) {
          /* the next folder */
        }
      }
      if (out.length >= 40) break; // a batch at a time: the window asks again for the rest
    }
    return { ok: true, list: out };
  });
  /** a logo drawn by the game window: { name, png (base64) } -> written as data\rlcareercore\board\<name> */
  ctx.actions.register("logoPng", (p) => {
    const f = files();
    const name = p && typeof p.name === "string" ? p.name : "";
    if (!f || !/^[A-Za-z0-9_-]{1,80}\.png$/.test(name)) return { ok: false };
    const bytes = Buffer.from(String((p && p.png) || ""), "base64");
    // a PNG and nothing else (its signature), not too big
    if (bytes.length < 100 || bytes.length > PNG_MAX || bytes.readUInt32BE(0) !== 0x89504e47) return { ok: false };
    const dst = path.join(f.dir, "board", name);
    try {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      const tmp = dst + "." + process.pid + ".tmp";
      fs.writeFileSync(tmp, bytes);
      fs.renameSync(tmp, dst);
      // the crest a co-op host's board waited for: the board again, now with it
      if (wantedSvgs.delete(name) && fromHost && !wantedSvgs.size && Date.now() - fromHost.at < SHARED_MS) showHostBoard(fromHost.shared);
      return { ok: true };
    } catch (e) {
      log.warn("logo png:", e.message);
      return { ok: false };
    }
  });

  ctx.actions.register(
    "bmState",
    () => {
      const st = status();
      const ins = installed();
      return {
        enabled: enabled(),
        liveAllowed: liveAllowed(),
        bm: ins.bm,
        installed: ins.dll && ins.line,
        upToDate: ins.same,
        shipped: fs.existsSync(DLL_SRC),
        alive: st.alive,
        where: st.where || "none",
        live: st.live || null,
        editor: st.editor || null,
        items: (itemsIdx && itemsIdx.count) || 0,
        thumbs: { made: thumbMade, total: thumbTotal, busy: !!worker },
      };
    },
    { duringMatch: true }
  );

  ctx.actions.register("live", (p) => {
    if (!liveAllowed()) return { ok: false, why: "off" };
    const f = files();
    const st = f ? link.readStatus(f) : { alive: false };
    if (!st.alive) return { ok: false, why: "rl" };
    const preset = model.cleanPreset(p && p.preset, 0, cat());
    // the newest look wins: one the plugin has not read yet is replaced
    if (lastPreview) fs.rmSync(lastPreview, { force: true });
    lastPreview = link.send(f, "preview", { preset, team: p && p.team === "orange" ? "orange" : "blue", lang: lang() });
    return { ok: true, where: st.where, live: st.live || null };
  });

  ctx.actions.register("liveStop", () => {
    const f = files();
    if (!f || !link.readStatus(f).alive) return { ok: false };
    if (lastPreview) fs.rmSync(lastPreview, { force: true });
    lastPreview = null;
    link.send(f, "stop", { reason: "the hub's editor" });
    return { ok: true };
  });

  ctx.actions.register("editInGame", (p) => {
    const state = ctx.game.state();
    if (!isCareer(state)) throw new Error("no career loaded");
    const f = files();
    const st = f ? link.readStatus(f) : { alive: false };
    if (!enabled()) return { ok: false, why: "off" };
    if (!st.alive) return { ok: false, why: "rl" };
    if (st.where === "online") return { ok: false, why: "online" };
    const d = dataOf(state);
    const index = Number.isInteger(p && p.index) && p.index >= 0 && p.index < d.presets.length ? p.index : d.active;
    published = "";
    publish(state);
    link.send(f, "edit", {
      career: careerKey(),
      careerName: careerName(),
      lang: lang(),
      active: d.active,
      index,
      team: p && p.team === "orange" ? "orange" : "blue",
      presets: d.presets,
    });
    return { ok: true, where: st.where };
  });

  // ---------------------------------------------------------------- the hub's match keys (match-binds.js)

  let bindsSent = "";
  let bindsPid = null;
  let bindsWarned = "";
  /** "Tactic and kickoff keys in career matches" to the plugin: when it changes, and again when Rocket League
   *  restarted (the plugin keeps it in its own file too, so a match without the hub running still has it) */
  function sendMatchBinds() {
    const f = files();
    if (!f || !enabled()) return;
    const st = link.readStatus(f);
    if (!st.alive) return;
    const cfg = matchBinds.config((k) => ctx.settings.get(k));
    const text = JSON.stringify(cfg);
    const pid = st.pid === undefined ? null : st.pid;
    if (text === bindsSent && pid === bindsPid) return;
    link.send(f, "match-binds", cfg);
    bindsSent = text;
    bindsPid = pid;
    if (text !== bindsWarned) {
      bindsWarned = text;
      log.info(`controls in career matches: ${cfg.mode}${cfg.mode === "own" ? " " + JSON.stringify(cfg.keys) : ""}`);
      for (const w of matchBinds.warnings(cfg)) {
        if (w.why === "rl") log.warn(`controls in career matches: ${w.key} (${w.action}) is used by Rocket League too (${w.what.en})`);
        else if (w.why === "hub") log.warn(`controls in career matches: ${w.key} (${w.action}) is one of the hub's own keys: it carries only that button in the match`);
        else log.warn(`controls in career matches: ${w.key} carries ${w.with} and ${w.action}`);
      }
    }
  }

  // ---------------------------------------------------------------- our keys in Rocket League (rl-keys.js)

  let keysSent = "";
  let keysPid = null;
  /** "Keys in Rocket League" to the plugin: when they change and when Rocket League restarted (the plugin keeps them
   *  in keys.json too, for its next start) */
  function sendKeys() {
    const f = files();
    if (!f || !enabled()) return;
    const st = link.readStatus(f);
    if (!st.alive) return;
    const cfg = rlKeys.config((k) => ctx.settings.get(k));
    const text = JSON.stringify(cfg);
    const pid = st.pid === undefined ? null : st.pid;
    if (text === keysSent && pid === keysPid) return;
    link.send(f, "keys", cfg);
    if (text !== keysSent) {
      log.info(`keys in Rocket League: ${rlKeys.ACTIONS.map((a) => `${a} ${cfg.pad[a]}/${cfg.kb[a]}`).join(", ")}`);
      for (const c of rlKeys.clashes(cfg)) log.warn(`keys in Rocket League: ${c.a} and ${c.b} are both on ${c.key}`);
    }
    keysSent = text;
    keysPid = pid;
  }

  // ---------------------------------------------------------------- where the match notices show (notices.js)

  let noticesSent = "";
  let noticesPid = null;
  let noticesAt = 0;
  /** "Notices in the match" to the plugin: when it changes, again when Rocket League restarted, and when the
   *  plugin says another spot (reloaded in the same game: it keeps the spot only in memory) */
  function sendNotices() {
    const f = files();
    if (!f || !enabled()) return;
    const st = link.readStatus(f);
    if (!st.alive) return;
    // the queue bar's own spot comes along ("" = with the notices; rl-keys.js)
    const cfg = { ...notices.config((k) => ctx.settings.get(k)), queue: rlKeys.queueSpot(ctx.settings.get("queuePosition")) };
    const text = JSON.stringify(cfg);
    const pid = st.pid === undefined ? null : st.pid;
    const now = Date.now();
    const other = ((typeof st.notices === "string" && st.notices !== cfg.position) || (typeof st.queueSpot === "string" && st.queueSpot !== cfg.queue)) && now - noticesAt > 3000;
    if (text === noticesSent && pid === noticesPid && !other) return;
    link.send(f, "notices", cfg);
    if (text !== noticesSent) log.info(`notices in the match: ${cfg.position}${cfg.queue ? `, the queue bar: ${cfg.queue}` : ""}`);
    noticesSent = text;
    noticesPid = pid;
    noticesAt = now;
  }

  // ---------------------------------------------------------------- pictures for the in-game editor

  let worker = null;
  let workerIdleAt = 0;
  let thumbMade = 0;
  let thumbTotal = 0;
  let swept = false;
  /** a full pass is running: its result is logged once when the worker runs dry */
  let held = false; // the worker waits for the end of a match
  let sweeping = false;
  /** pictures that cannot be made from this Rocket League (other encryption, no picture inside): not tried again */
  const unmakeable = new Set();
  let fileIdx = null;
  const thumbsWanted = () => enabled() && ctx.settings.get("thumbs") !== false;

  function cookedFiles() {
    if (fileIdx) return fileIdx;
    const dir = cookedDir();
    if (!dir) return null;
    try {
      fileIdx = require("./thumbs").indexFiles(fs.readdirSync(dir));
    } catch (e) {
      fileIdx = null;
    }
    return fileIdx;
  }

  function startWorker() {
    if (worker) return worker;
    const f = files();
    const dir = cookedDir();
    const key = packageKey();
    if (!f || !dir || !key) return null;
    let Worker;
    try {
      ({ Worker } = require("worker_threads"));
    } catch (e) {
      return null;
    }
    try {
      fs.mkdirSync(f.thumbs, { recursive: true });
      worker = new Worker(path.join(__dirname, "thumbs-worker.js"), { workerData: { cookedDir: dir, key: Buffer.from(key), outDir: f.thumbs, size: 128 } });
    } catch (e) {
      log.warn("item pictures for Rocket League: no worker (" + ((e && e.message) || e) + ")");
      worker = null;
      return null;
    }
    if (worker.unref) worker.unref();
    workerIdleAt = 0;
    held = false;
    worker.on("message", (m) => {
      if (m && m.idle) {
        workerIdleAt = Date.now();
        if (sweeping) log.info(`item pictures for Rocket League: ${thumbMade} made (of ${thumbTotal})`);
        sweeping = false;
        return;
      }
      workerIdleAt = 0;
      if (m && m.game) {
        // a picture Rocket League read itself is a PNG now, in the game's folder and in the hub's own cache
        if (m.result === "made") {
          gameMade++;
          unmakeable.delete(String(m.pkg).toLowerCase());
          gamePicturesSoon();
        } else gameNone.add(String(m.pkg).toLowerCase());
        return;
      }
      // the plugin looks for a missing picture again every few seconds: no need to tell it
      if (m && (m.result === "made" || m.result === "kept")) thumbMade++;
      else if (m && m.pkg && (m.result === "none" || m.result === "error")) unmakeable.add(String(m.pkg).toLowerCase());
    });
    worker.on("error", (e) => log.warn("item pictures for Rocket League:", e));
    worker.on("exit", () => {
      worker = null;
    });
    return worker;
  }

  /** the pictures the in-game editor asked for, first */
  function want(list) {
    if (!thumbsWanted() || !installed().dll) return;
    const idx = cookedFiles();
    const jobs = list.filter(
      (p) => typeof p === "string" && !unmakeable.has(p.toLowerCase()) && (!idx || require("./thumbs").exactFile(idx, p)),
    );
    if (!jobs.length) return;
    const w = startWorker();
    if (w) w.postMessage({ jobs, first: true });
  }

  /** every picture of the game's list, once per session, in the background */
  function feed(again) {
    if (!thumbsWanted()) return;
    if (swept && !again) return;
    const ins = installed();
    const idx = items();
    const cooked = cookedFiles();
    if (!ins.dll || !idx || !cooked) return;
    const thumbsMod = require("./thumbs");
    const jobs = bmItems.thumbPackages(idx).filter((p) => thumbsMod.exactFile(cooked, p));
    if (!jobs.length) return;
    const w = startWorker();
    if (!w) return;
    swept = true;
    sweeping = true;
    thumbTotal = jobs.length;
    thumbMade = 0;
    w.postMessage({ jobs });
  }

  // ---- pictures Rocket League reads itself. About a third of the picture packages are closed with keys only the
  // game has (every newer car, wheel and decal), and the newest cars lie under file names nobody can guess. Our
  // plugin lets the game's own loader open them and hands the pixels over (pictures_game.cpp); here they become the
  // same small PNGs as all the others. Asked once the pass over the readable packages is through, while the game
  // is there; what was made stays on disk, so every picture is asked for once.
  const gameAsked = new Map(); // package (lower case) -> when it was asked
  const gameNone = new Set(); // the game has no picture for these either
  let gameOff = false; // this Rocket League gives no way to its pictures
  let gameQuiet = 0; // asked so many times in a row without one word back
  let gameEventAt = 0;
  let gameMade = 0;
  let gameSoon = null;

  /** pages that showed "no picture" ask again, a moment after the last new one */
  function gamePicturesSoon() {
    if (gameSoon) return;
    gameSoon = setTimeout(() => {
      gameSoon = null;
      if (api.onGamePictures) api.onGamePictures();
      ctx.ui.push("bm", { kind: "pictures" });
    }, 1500);
    if (gameSoon.unref) gameSoon.unref();
  }

  function askGame() {
    if (gameOff || !thumbsWanted() || sweeping || !swept) return;
    const f = files();
    const idx = items();
    const cooked = cookedFiles();
    if (!f || !idx || !cooked || !installed().dll) return;
    // only where the plugin works on them: in a match the 2700 names alone made the game wait, every 90 seconds
    const st = link.readStatus(f);
    if (!st.alive || (st.where !== "menu" && st.where !== "freeplay")) return;
    const thumbsMod = require("./thumbs");
    const now = Date.now();
    // asked, and the plugin went quiet since (the game was closed with pictures still waiting): asked again
    const quiet = now - gameEventAt > 90000;
    const want = [];
    const seen = new Set();
    for (const list of Object.keys(idx.lists || {}))
      for (const x of idx.lists[list] || []) {
        const pkg = idx.thumb(x[0]);
        const k = pkg ? pkg.toLowerCase() : "";
        if (!k || seen.has(k) || gameNone.has(k) || !/^[A-Za-z0-9_\-]+$/.test(pkg)) continue;
        seen.add(k);
        if (!unmakeable.has(k) && thumbsMod.exactFile(cooked, pkg)) continue; // ours to read
        const at = gameAsked.get(k);
        if (at && !(quiet && now - at > 90000)) continue;
        if (fs.existsSync(path.join(f.thumbs, pkg + ".png"))) {
          gameAsked.set(k, Infinity); // made in an earlier session
          continue;
        }
        want.push({ id: x[0], pkg });
      }
    if (!want.length) return;
    if (gameQuiet >= 2) {
      // a user's log: 221 times in one evening, and never an answer
      gameOff = true;
      log.info("item pictures: Rocket League does not answer: not asked again until the next start");
      return;
    }
    gameQuiet++;
    for (let i = 0; i < want.length; i += 250) link.send(f, "game-thumbs", { want: want.slice(i, i + 250) });
    for (const w of want) gameAsked.set(w.pkg.toLowerCase(), now);
    gameEventAt = now;
    log.info(`item pictures: ${want.length} asked of Rocket League itself (packages only the game opens)`);
  }

  /** the plugin made pictures (raw files) or found none */
  function gamePictures(ev) {
    gameEventAt = Date.now();
    gameQuiet = 0;
    if (ev.off) {
      gameOff = true;
      log.info("item pictures: this Rocket League gives no way to the pictures in its closed packages");
      return;
    }
    for (const p of Array.isArray(ev.none) ? ev.none : []) if (typeof p === "string") gameNone.add(p.toLowerCase());
    const f = files();
    const made = (Array.isArray(ev.made) ? ev.made : []).filter((p) => typeof p === "string" && /^[A-Za-z0-9_\-]+$/.test(p));
    if (!f || !made.length) return;
    const thumbsMod = require("./thumbs");
    const cache = api.pictureCache ? api.pictureCache() : null;
    const cooked = cookedFiles();
    const w = startWorker();
    if (!w) return;
    w.postMessage({
      raw: made.map((pkg) => {
        const name = cache ? thumbsMod.cacheName(cooked, pkg) : null;
        return { pkg, file: path.join(f.thumbsRaw, pkg + ".raw"), also: name ? path.join(cache, name) : null };
      }),
    });
    if (ev.left === 0) log.info(`item pictures: Rocket League read ${gameMade + made.length} itself so far`);
  }

  /** thousands of pictures the first time: they wait while a match runs, and while one starts */
  function holdPictures() {
    if (!worker) return;
    const s = files() ? link.readStatus(files()) : { alive: false };
    const st = ctx.game.state();
    const hold = !!((st && st.pendingMatch != null) || (s.alive && s.where && s.where !== "menu" && s.where !== "freeplay"));
    if (hold === held) return;
    held = hold;
    worker.postMessage({ hold });
  }

  function idleWorker() {
    // a worker with nothing to do for a minute goes; it comes back when pictures are wanted
    if (worker && workerIdleAt && Date.now() - workerIdleAt > 60000) {
      worker.postMessage({ stop: true });
      worker = null;
    }
  }

  // ---------------------------------------------------------------- timers

  const first = setTimeout(() => {
    ensureInstalled();
    items();
    feed(false);
  }, 8000);
  if (first.unref) first.unref();
  every(120000, () => {
    ensureInstalled();
    feed(false);
    idleWorker();
  });
  every(800, poll);
  every(5000, askGame);
  every(2000, holdPictures);
  every(1000, freeLook);
  every(3000, freezeLog);
  every(1000, sendMatchBinds);
  every(1000, sendNotices);
  every(1000, sendKeys);
  every(1000, resendForMatch);
  ctx.settings.onChange &&
    ctx.settings.onChange((e) => {
      const key = e && e.key;
      if (key === "inGame") ensureInstalled();
      if (key === "matchBinds" || Object.values(matchBinds.SETTING).includes(key)) sendMatchBinds();
      if (key === notices.SETTING || key === "queuePosition") sendNotices();
      if (/^key[A-Z]/.test(String(key || ""))) sendKeys();
      if (key === "live" && ctx.settings.get("live") === false) {
        const f = files();
        if (f && link.readStatus(f).alive) link.send(f, "stop", { reason: "live preview switched off" });
      }
    });

  return {
    items,
    lists,
    find,
    thumbOf,
    thumbsDir,
    unpaintable,
    absent,
    publish,
    busy,
    stopForMatch,
    matchLook,
    sendBoard,
    dispose() {
      clearTimeout(first);
      for (const t of timers) clearInterval(t);
      if (worker) worker.postMessage({ stop: true });
      worker = null;
    },
  };
};
