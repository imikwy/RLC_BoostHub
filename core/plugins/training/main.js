"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile, spawn } = require("child_process");
const M = require("./model");

/**
 * Training (main process, player careers). Everything goes through the shared career (ctx.career):
 *
 *   - free play counts: our BakkesMod plugin (car-presets, RLCareerCore.dll) reports the time really played in free
 *     play and the touches of the ball ("freeplay" in status.json). Every 5 minutes with the ball becomes a little XP
 *     (ctx.career.train, so the coach, condition and burnout count), a little load (ctx.career.nudge), and a line
 *     in the game ("training" / "training-toast" commands). Free play and Heatseeker share one limit a day.
 *   - Heatseeker against a bot: Rocket League's own Heatseeker mode, you against BoostHub's own Heatseeker bot
 *     (rlbot/heatseeker_bot.py) at three levels,
 *     started through the hub's RLBot (heatseeker/heatseeker.py). Graded by the score; a win opens the next bot.
 *   - the club's weekly drill (the game's own): every result goes into a record book, a personal best or a new map
 *     gives a little more (the "training" modifier while the game's applyDrillSession runs), and good grades open
 *     the next drill without paying for it (the game's own drillsOwned list).
 *   - the drill level: a drill suggests its map by the player's own results (easy first, up after a B or better),
 *     not by the career rating as the game does (league:suggestedLevel, league:drillMapOf);
 *   - a simulated drill gets the grade the player has played himself (league:bestPlayedGrade in league:simulateDrill).
 *   - three goals a week, a streak of days with training, and the career memory (ctx.career.remember).
 *
 * It never closes Rocket League or any process it did not start, and starts nothing in a test run.
 */
module.exports = function activate(ctx) {
  const log = ctx.log;
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({
      day: null, // { date, xp, blocks, heat }
      streak: null, // { last, days, best }
      week: null, // { key, freeplayMin, heatWins, drillGrade, done: [] }
      heat: {}, // level -> record (model.heatRecord)
      book: {}, // drill map id -> { best, last, runs }
      unlock: { points: 0 },
      totals: { freeplayMin: 0, blocks: 0, heatPlayed: 0, xp: 0 },
      log: [], // newest first: { date, kind, ... }
      last: null, // the last result, for the result card
    }),
  });

  // ------------------------------------------------------------------ basics

  const setting = (key) => {
    try {
      return ctx.settings.get(key);
    } catch (e) {
      return undefined;
    }
  };
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const lang = () => {
    try {
      return String(ctx.game.language() || "en").startsWith("de") ? "de" : "en";
    } catch (e) {
      return "en";
    }
  };
  // de/en only: texts for our BakkesMod plugin in Rocket League (its font has only Latin letters)
  const L = (de, en) => (lang() === "de" ? de : en);
  /** a text in the game's language ({ de, en }, {name} filled from vars); ctx.t looks other languages up */
  const T = (o, vars) => {
    if (typeof ctx.t === "function") return ctx.t(o, vars);
    const s = String(o[lang()] ?? o.en ?? "");
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m)) : s;
  };
  const testRun = () => !!process.env.NODE_TEST_CONTEXT;
  const on = (state) => !!state && Array.isArray(state.players) && ctx.career.isPlayer(state) && setting("enabled") !== false;
  const userOf = (state) => (state.players || []).find((p) => p && p.id === state.userPlayerId) || null;
  const scale = () => M.SCALE[setting("xp")] || 1;
  const league = (name) => {
    try {
      const f = ctx.game.get("league", name);
      return f == null ? null : f;
    } catch (e) {
      return null;
    }
  };
  const mainGet = (name) => {
    try {
      return ctx.game.get("main", name);
    } catch (e) {
      return null;
    }
  };
  const save = () => {
    try {
      ctx.game.save();
    } catch (e) {
      // the game saves at its next step anyway
    }
  };
  const push = (name, data) => {
    try {
      ctx.ui.push(name, data);
    } catch (e) {
      // the window is not there
    }
  };

  /** the day's record, the week's, the streak: each made fresh when the date moved on */
  function dayOf(state, d) {
    d.day = M.dayOf(d.day, state.currentDate);
    return d.day;
  }
  function weekOf(state, d) {
    const key = M.weekKey(state.currentDate);
    if (!d.week || d.week.key !== key) d.week = { key, freeplayMin: 0, heatWins: 0, drillGrade: null, done: [] };
    return d.week;
  }
  const goalsOf = (state, d) => {
    const u = userOf(state);
    return M.weekGoals(weekOf(state, d).key, u ? Number(u.id) || 0 : 0);
  };
  function note(d, entry) {
    d.log.unshift(entry);
    if (d.log.length > 40) d.log.length = 40;
  }

  /** XP of a session within the day's limit: the streak's bonus on top, then cut to what is left */
  function grant(state, d, xp, why) {
    const day = dayOf(state, d);
    const want = Math.round(xp * (1 + M.streakBonus(M.trainedOn(d.streak, state.currentDate).days)));
    const give = Math.min(want, M.room(day, scale()));
    day.xp += give;
    const got = give > 0 ? ctx.career.train(give, why, state) : 0;
    d.totals.xp = (Number(d.totals.xp) || 0) + got;
    d.streak = M.trainedOn(d.streak, state.currentDate);
    return { asked: want, counted: give, got: Math.round(got), capped: give < want };
  }

  /** the week's goals: each one done gives its XP once */
  function checkGoals(state, d) {
    const w = weekOf(state, d);
    for (const g of goalsOf(state, d)) {
      if (w.done.includes(g.id)) continue;
      if (!M.goalProgress(g, w).done) continue;
      w.done.push(g.id);
      const got = Math.round(ctx.career.train(Math.round(M.GOAL_XP * scale()), `training: weekly goal ${g.id}`, state));
      d.totals.xp = (Number(d.totals.xp) || 0) + got;
      note(d, { date: state.currentDate, kind: "goal", goal: g.id, target: g.target, xp: got });
      push("goal", { goal: g.id, xp: got });
      toastInGame(L("WOCHENZIEL", "WEEKLY GOAL"), L(`Geschafft: +${got} XP`, `Done: +${got} XP`));
    }
  }

  // ------------------------------------------------------------------ our BakkesMod plugin

  const bm = () => {
    try {
      return ctx.services.get("bm-plugin");
    } catch (e) {
      return null;
    }
  };
  /** the plugin's status.json, or null when it is not running */
  function bmStatus() {
    const s = bm();
    const dir = s && typeof s.linkDir === "function" ? s.linkDir() : null;
    if (!dir) return null;
    try {
      const st = JSON.parse(fs.readFileSync(path.join(dir, "status.json"), "utf8"));
      if (!st || st.kind !== "rlcareercore-status" || !(Number(st.v) >= 1)) return null;
      const alive = typeof st.at === "number" && Date.now() - st.at < 5000 && st.loaded !== false;
      return alive ? st : null;
    } catch (e) {
      return null;
    }
  }
  function toGame(cmd, payload) {
    const s = bm();
    if (!s || typeof s.send !== "function") return false;
    return safe(`send ${cmd}`, () => s.send(cmd, payload), false);
  }
  function toastInGame(title, line) {
    if (setting("hud") === false) return;
    toGame("training-toast", { title, line });
  }

  /** a drill of the game running (its own free play match: never counted as free play) */
  const DRILL_BUSY = new Set(["preparing", "launching", "loading", "ready", "running", "choice", "between", "restarting", "closing"]);
  function drillBusy() {
    const drills = mainGet("drills");
    const st = drills && typeof drills.status === "function" ? safe("drill status", () => drills.status(), null) : null;
    return !!(st && st.phase && DRILL_BUSY.has(String(st.phase)));
  }

  // ------------------------------------------------------------------ free play

  let fp = null; // { base, last } in the plugin's running totals (model.freeplayStep); not saved
  let fpView = { counting: false, why: "off", activeMs: 0, touches: 0 };
  let sentHud = "";
  let sentAt = 0;

  /** why free play does not count right now, or null when it does */
  function freeplayBlocked(state, st) {
    if (setting("freeplay") === false) return "off";
    // in a friend's co-op career party our free play is for our player there (the co-op plugin counts it)
    if (inCoopCareer()) return "coop";
    if (!on(state)) return "career";
    if (!st) return "plugin";
    if (st.where !== "freeplay") return "where";
    if (state.pendingMatch != null) return "match";
    if (drillBusy()) return "drill";
    if (heat.child && heat.mode === "heatseeker") return "heat";
    if ((st.editor && st.editor.open) || st.showroom) return "editor";
    if (!st.freeplay) return "old";
    return null;
  }

  /** what free play shows now: the tick's numbers, the reason read again (the tick may still hold the one from
   * before a career was loaded, up to 5 seconds) */
  function fpNow(state) {
    if (fpView.counting) return fpView;
    const why = safe("free play why", () => freeplayBlocked(state, bmStatus()), fpView.why);
    return { ...fpView, why: why || fpView.why };
  }

  /** are we a friend in someone's co-op career party now */
  function inCoopCareer() {
    const co = ctx.services.has("coop") ? safe("coop", () => ctx.services.get("coop"), null) : null;
    const p = co && typeof co.friendParty === "function" ? safe("coop party", () => co.friendParty(), null) : null;
    return !!(p && p.kind === "career");
  }

  function freeplayTick() {
    const state = ctx.game.state();
    const st = bmStatus();
    const totals = st && st.freeplay ? { touches: Number(st.freeplay.touches) || 0, activeMs: Number(st.freeplay.activeMs) || 0 } : null;
    const why = freeplayBlocked(state, st);
    if (!totals) {
      fp = null;
      fpView = { counting: false, why: why || "plugin", activeMs: 0, touches: 0 };
      return hud(state, false);
    }
    if (why) {
      // the time and touches meanwhile do not count: the block keeps what it had
      if (fp && fp.last) {
        const reset = totals.activeMs < fp.last.activeMs || totals.touches < fp.last.touches;
        const da = reset ? 0 : totals.activeMs - fp.last.activeMs;
        const dt = reset ? 0 : totals.touches - fp.last.touches;
        const held = { activeMs: fp.last.activeMs - fp.base.activeMs, touches: fp.last.touches - fp.base.touches };
        fp = reset ? { base: { activeMs: totals.activeMs - held.activeMs, touches: totals.touches - held.touches }, last: totals } : { base: { activeMs: fp.base.activeMs + da, touches: fp.base.touches + dt }, last: totals };
      } else fp = { base: { ...totals }, last: { ...totals } };
      fpView = { counting: false, why, activeMs: fp.last.activeMs - fp.base.activeMs, touches: fp.last.touches - fp.base.touches };
      return hud(state, !!st && st.where === "freeplay" && (why === "editor" || why === "old"));
    }
    const r = M.freeplayStep(fp, totals);
    fp = r.fp;
    fpView = { counting: true, why: null, activeMs: fp.last.activeMs - fp.base.activeMs, touches: fp.last.touches - fp.base.touches };
    if (r.blocks.length) safe("free play block", () => blocksDone(state, r.blocks));
    hud(state, true);
  }

  function blocksDone(state, blocks) {
    const d = store.get(state);
    const u = userOf(state);
    for (const b of blocks) {
      const w = weekOf(state, d);
      if (!b.ok) {
        note(d, { date: state.currentDate, kind: "freeplay", minutes: b.minutes, touches: b.touches, xp: 0, idle: true });
        toastInGame(L("FREEPLAY", "FREE PLAY"), L(`Nur ${b.touches} Ballkontakte: dieser Block zaehlt nicht`, `Only ${b.touches} touches: this block does not count`));
        continue;
      }
      const day = dayOf(state, d);
      day.blocks++;
      w.freeplayMin += b.minutes;
      d.totals.freeplayMin = (Number(d.totals.freeplayMin) || 0) + b.minutes;
      d.totals.blocks = (Number(d.totals.blocks) || 0) + 1;
      const g = grant(state, d, M.blockXp(b, scale()), "training: free play");
      if (u) ctx.career.nudge(u, { fatigue: M.RULES.blockFatigue }, "training: free play");
      note(d, { date: state.currentDate, kind: "freeplay", minutes: b.minutes, touches: b.touches, xp: g.got, capped: g.capped });
      const busy = b.touches / Math.max(1, b.minutes) >= M.RULES.busyPerMinute;
      if (g.counted > 0) toastInGame(`+${g.got} XP`, busy ? L(`Starker Block: ${b.touches} Ballkontakte`, `Strong block: ${b.touches} touches`) : L(`${b.minutes} Minuten Freeplay, ${b.touches} Ballkontakte`, `${b.minutes} minutes of free play, ${b.touches} touches`));
      else toastInGame(L("TAGESLIMIT", "DAILY LIMIT"), L("Freeplay zaehlt morgen wieder", "Free play counts again tomorrow"));
      push("block", { xp: g.got, touches: b.touches });
      log.info(`free play: ${b.minutes} min, ${b.touches} touches, ${g.got} XP${g.capped ? " (daily limit)" : ""}`);
    }
    checkGoals(state, d);
    save();
  }

  /** the line in the game: shown in free play while a career is loaded; sent again when it changed */
  function hud(state, show) {
    const s = state && on(state) ? store.get(state) : null;
    const day = s ? M.dayOf(s.day, state.currentDate) : null;
    const cap = Math.round(M.RULES.dayCap * scale());
    const body = {
      on: !!(show && s && setting("hud") !== false && setting("freeplay") !== false),
      lang: lang(),
      blockMs: M.RULES.blockMs,
      baseActiveMs: fp ? fp.base.activeMs : 0,
      baseTouches: fp ? fp.base.touches : 0,
      today: day ? day.xp : 0,
      cap,
      full: !!(day && day.xp >= cap),
    };
    const text = JSON.stringify(body);
    // again every 30 s while the plugin runs: it forgets everything when Rocket League starts again
    if (text === sentHud && Date.now() - sentAt < 30000) return;
    if (!bmStatus() && text === sentHud) return;
    if (toGame("training", body)) {
      sentHud = text;
      sentAt = Date.now();
    }
  }

  const fpTimer = setInterval(() => safe("free play", freeplayTick), 5000);
  if (fpTimer && typeof fpTimer.unref === "function") fpTimer.unref();

  // ------------------------------------------------------------------ Heatseeker

  const heat = { child: null, mode: null, level: null, live: null, startedState: null, files: null, error: null, startedAt: 0 };

  function resources() {
    const res = typeof process.resourcesPath === "string" && process.resourcesPath ? process.resourcesPath : null;
    const machine = mainGet("machine");
    const py = machine && machine.python && machine.python.exe && fs.existsSync(machine.python.exe) ? machine.python.exe : res ? path.join(res, "python", "python.exe") : null;
    const rlbot = res ? path.join(res, "rlbot") : null;
    return {
      python: py && fs.existsSync(py) ? py : null,
      rlbotDir: rlbot && fs.existsSync(path.join(rlbot, "start_match.py")) ? rlbot : null,
      server: rlbot && fs.existsSync(path.join(rlbot, "core", "RLBotServer.exe")) ? path.join(rlbot, "core", "RLBotServer.exe") : null,
      launcher: machine && machine.rl && machine.rl.platform === "epic" ? "Epic" : "Steam",
    };
  }

  function running(exe) {
    return new Promise((resolve) => {
      if (process.platform !== "win32") return resolve(false);
      execFile("tasklist", ["/FI", `IMAGENAME eq ${exe}`, "/FO", "CSV", "/NH"], { windowsHide: true, timeout: 5000 }, (err, out) =>
        resolve(err ? null : String(out || "").toLowerCase().includes(`"${exe.toLowerCase()}"`))
      );
    });
  }

  const rlWindow = () => (ctx.services.has("rl-window") ? safe("rl-window", () => ctx.services.get("rl-window"), null) : null);
  /** the open Rocket League made ready for RLBot (link.js) */
  const link = require("./link")({
    running,
    forUs: async () => {
      const w = rlWindow();
      return w && typeof w.forUs === "function" ? w.forUs() : null;
    },
    // the menu inside Rocket League: the player cannot close the game without closing the hub
    get relink() {
      const w = rlWindow();
      return /** @type {any} */ (globalThis).__rlcIngameHost && w && typeof w.relink === "function" ? () => w.relink("for the training") : null;
    },
    env: hubEnv,
    start: startServer,
    log,
  });
  /** a Rocket League in fullscreen made borderless while a drill runs in it (display.js) */
  const display = require("./display")({
    ini: () => path.join(require("electron").app.getPath("documents"), "My Games", "Rocket League", "TAGame", "Config", "TASystemSettings.ini"),
    marker: () => path.join(require("electron").app.getPath("userData"), "drill-display.json"),
    screens: () => {
      const { screen } = require("electron");
      const main = screen.getPrimaryDisplay();
      const all = [main, ...screen.getAllDisplays().filter((d) => d.id !== main.id)];
      return all.map((d) => {
        const b = typeof screen.dipToScreenRect === "function" ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
        return { w: b.width, h: b.height };
      });
    },
    send: async (cmd) => {
      const rcon = mainGet("rconSend");
      if (typeof rcon !== "function") throw new Error("no link to BakkesMod's console");
      await rcon(["rcon_refresh_allowed", `unreal_command "${cmd}"`], 3000);
    },
    running: () => running("RocketLeague.exe"),
    busy: drillBusy,
    log,
  });
  const displayTimer = setInterval(() => display.look().catch((e) => log.warn("training: the game's display:", e)), 1000);
  if (displayTimer && typeof displayTimer.unref === "function") displayTimer.unref();
  /** the hub's environment for RLBot and its bots (Nexto's numpy and torch), null when it is not there */
  function hubEnv() {
    const fn = mainGet("rlbotEnv");
    return typeof fn === "function" ? safe("rlbotEnv", () => fn(), null) : null;
  }
  /** RLBot's server, started with the hub's own Python (rlbot/server.py); true once it listens */
  function startServer(env) {
    const r = resources();
    if (testRun() || !r.python || !r.rlbotDir || !r.server) return Promise.resolve(false);
    const python = r.python;
    return new Promise((resolve) => {
      execFile(python, [path.join(__dirname, "rlbot", "server.py"), r.rlbotDir, r.server], { cwd: path.dirname(python), windowsHide: true, timeout: 20000, env }, (err, out, said) => {
        for (const line of `${out || ""}\n${said || ""}`.split(/\r?\n/)) if (line.trim()) log.info(line.trim());
        resolve(!err);
      });
    });
  }

  /**
   * The bot of a level: BoostHub's Heatseeker bot (rlbot/heatseeker_bot.py) at that level, run with the hub's Python
   * like the hub's own bots (a bot file of its own, the command shell-free: the script's path and arguments as data).
   */
  function botFor(level, python, dir) {
    const script = path.join(__dirname, "rlbot", "heatseeker_bot.py");
    const lv = M.HEAT_LEVELS[level] ? level : "easy";
    const args = Buffer.from(JSON.stringify([script, "--level", lv]), "utf8").toString("base64");
    const code = ["import base64,json,os,runpy,sys", `sys.argv=json.loads(base64.b64decode('${args}'))`, "sys.path.insert(0,os.path.dirname(sys.argv[0]))", "runpy.run_path(sys.argv[0],run_name='__main__')"].join("\n");
    const command = `.\\python.exe -c "import base64;exec(base64.b64decode('${Buffer.from(code, "utf8").toString("base64")}'))"`;
    const toml = [
      "#:schema https://rlbot.org/schemas/agent.json",
      "# Written by BoostHub's training for one Heatseeker match.",
      "[settings]",
      'name = "Heatseeker Bot"',
      `root_dir = ${JSON.stringify(path.dirname(python).replace(/\\/g, "/"))}`,
      `run_command = ${JSON.stringify(command)}`,
      `agent_id = "boosthub/heatseeker-${lv}"`,
      "",
      "[details]",
      'description = "BoostHub\'s Heatseeker bot: keeps goal, meets the homing ball in the air, challenges low balls."',
      'developer = "BoostHub"',
      'language = "python"',
      'tags = ["1v1", "heatseeker"]',
      "",
    ].join("\n");
    const file = path.join(dir, `heatseeker-${lv}.bot.toml`);
    fs.writeFileSync(file, toml, "utf8");
    return { type: "rlbot", botToml: file.replace(/\\/g, "/"), name: "Heatseeker Bot" };
  }

  // ---- maps for free play: Rocket League's arenas (picked by the player) and workshop maps the player downloaded
  /** the arenas free play can use (RLBot's map names; a short list that loads for sure) */
  const ARENAS = [
    ["Stadium_P", "DFH Stadium"],
    ["EuroStadium_Night_P", "Mannfield (Night)"],
    ["cs_p", "Champions Field"],
    ["TrainStation_Night_P", "Urban Central (Night)"],
    ["Park_Night_P", "Beckwith Park (Midnight)"],
    ["NeoTokyo_Standard_P", "Neo Tokyo"],
    ["beach_night_p", "Salty Shores (Night)"],
    ["Underwater_P", "AquaDome"],
    ["ChinaTown_P", "Forbidden Temple"],
    ["arc_standard_p", "Starbase ARC"],
    ["Farm_Night_P", "Farmstead (Night)"],
    ["UtopiaStadium_Dusk_P", "Utopia Coliseum (Dusk)"],
    ["Wasteland_Night_P", "Wasteland (Night)"],
    ["outlaw_p", "Deadeye Canyon"],
  ];
  let freeplayMap = "Stadium_P";
  /** where workshop maps are: the Steam workshop folder of Rocket League, and the player's own folder (setting) */
  function workshopFolders() {
    const out = [];
    const own = String(setting("workshopFolder") || "").trim();
    if (own) out.push(own);
    const machine = mainGet("machine");
    const dir = machine && machine.rl && machine.rl.dir ? String(machine.rl.dir) : "";
    const i = dir.toLowerCase().lastIndexOf("steamapps");
    if (i > 0) out.push(path.join(dir.slice(0, i), "steamapps", "workshop", "content", "252950"));
    return out;
  }
  /** the workshop maps found (.udk / .upk), each with its folder's name as the map's name; at most 200 */
  function workshopMaps() {
    const found = [];
    const walk = (dir, depth) => {
      if (depth > 3 || found.length >= 200) return;
      let list = [];
      try {
        list = fs.readdirSync(dir, { withFileTypes: true });
      } catch (e) {
        return;
      }
      for (const e of list) {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) walk(full, depth + 1);
        else if (/\.(udk|upk)$/i.test(e.name) && found.length < 200) {
          let size = 0;
          try {
            size = fs.statSync(full).size;
          } catch (err) {
            size = 0;
          }
          if (size < 200 * 1024) continue; // a package of the map, not the map
          const parent = path.basename(path.dirname(full));
          const name = /^\d+$/.test(parent) ? e.name.replace(/\.(udk|upk)$/i, "") : parent;
          found.push({ name: name.replace(/[_-]+/g, " ").trim(), file: full, size });
        }
      }
    };
    for (const f of workshopFolders()) walk(f, 0);
    return found;
  }
  ctx.actions.register("maps", () => ({ ok: true, arenas: ARENAS.map(([id, name]) => ({ id, name })), map: freeplayMap, workshop: workshopMaps(), folders: workshopFolders() }));
  ctx.actions.register("freeplay-map", (q) => {
    const id = q && ARENAS.some(([a]) => a === q.map) ? q.map : "Stadium_P";
    freeplayMap = id;
    return { ok: true, map: id };
  });
  /** a workshop map: our BakkesMod plugin loads it into the open Rocket League (free play there counts as always) */
  ctx.actions.register("workshop-start", async (q) => {
    const state = ctx.game.state();
    if (!on(state)) return { ok: false, error: "career" };
    const file = q && typeof q.file === "string" ? q.file : "";
    if (!workshopMaps().some((m) => m.file === file)) return { ok: false, error: "map" };
    if (state.pendingMatch != null || drillBusy() || heat.child) return { ok: false, error: "busy" };
    const rl = await running("RocketLeague.exe");
    if (!rl) {
      const open = mainGet("openGameInMenu");
      const machine = mainGet("machine");
      if (typeof open !== "function") return { ok: false, error: "rlbot" };
      const opened = await open(() => true, { steam: !(machine && machine.rl && machine.rl.platform === "epic"), plugin: true });
      if (!opened) return { ok: false, error: "rlbot" };
    }
    const sent = toGame("workshop", { file });
    log.info(`workshop map: ${path.basename(file)} ${sent ? "sent to the game" : "not sent (no plugin)"}`);
    return sent ? { ok: true } : { ok: false, error: "plugin" };
  });

  /** the preset from the garage: a drill and Heatseeker go around the game's own match start, where it is put on */
  const wearPreset = () =>
    safe("your preset", () => {
      const cars = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
      if (cars && typeof cars.wearPreset === "function") cars.wearPreset();
    }, null);

  /** RLBot launches: a Heatseeker match ("heatseeker", watched to the end) or free play ("freeplay", ends once up) */
  async function launch(mode, level) {
    const state = ctx.game.state();
    if (!on(state)) return { ok: false, error: "career" };
    if (testRun()) return { ok: false, error: "test" };
    if (heat.child) return { ok: false, error: "running" };
    const d = store.get(state);
    if (mode === "heatseeker" && (!M.HEAT_LEVELS[level] || !M.heatOpen(d.heat)[level])) return { ok: false, error: "locked" };
    if (state.pendingMatch != null || drillBusy()) return { ok: false, error: "busy" };
    const r = resources();
    if (!r.python || !r.rlbotDir || !r.server) return { ok: false, error: "rlbot" };
    heat.child = { pending: true }; // a second press meanwhile starts nothing
    const how = await link.ready().catch((e) => (log.warn("training: Rocket League could not be looked at:", e), "server"));
    heat.child = null;
    if (how === "normal") return { ok: false, error: "normal" }; // started by hand: RLBot cannot use it
    if (how === "failed") return { ok: false, error: "rlbot" };
    if (state.pendingMatch != null || drillBusy()) return { ok: false, error: "busy" };
    const rl = how !== "closed";
    if (mode === "heatseeker") wearPreset();
    // from here on it takes a while (the game may have to open): the window gets its answer now
    Object.assign(heat, { child: { pending: true }, mode, level: mode === "heatseeker" ? level : null, live: { stage: "starting" }, startedState: state, files: null, error: null, startedAt: Date.now() });
    push(mode === "heatseeker" ? "heat" : "freeplay", { stage: "starting", level });
    start(mode, level, how === "linked" ? { ...r, launcher: "NoLaunch" } : r, rl).catch((e) => {
      log.warn(`${mode} could not start:`, (e && e.message) || e);
      heat.child = null;
      heat.live = { stage: "failed" };
      push(mode === "heatseeker" ? "heat" : "freeplay", { stage: "failed", level, error: (e && e.message) || String(e) });
    });
    return { ok: true };
  }

  /**
   * The start itself, the hub's way: with Rocket League closed, its anti-cheat check and its own opening of the game
   * (Epic's sign-in copy and Steam handled, BakkesMod started), then RLBot only loads the match into it
   * ("NoLaunch"); the bots run with the hub's environment (rlbotEnv: Nexto's numpy and torch).
   */
  async function start(mode, level, r, rlOpen) {
    const say = (phase, msg) => {
      if (msg) log.info(`${mode}: ${msg}`);
      heat.live = { stage: "starting", msg: msg || null };
      push(mode === "heatseeker" ? "heat" : "freeplay", { stage: "starting", level, msg: msg || null });
    };
    let launcher = r.launcher;
    if (!rlOpen) {
      const ac = mainGet("anticheatClear");
      if (typeof ac === "function") {
        const res = await ac((msg) => say("launching", msg), () => false);
        if (res && res.ok === false && !res.aborted) throw new Error(res.error || "Easy Anti-Cheat is still running");
      }
      const open = mainGet("openGameInMenu");
      if (typeof open === "function") {
        const opened = await open(() => true, { steam: r.launcher === "Steam", say, plugin: true });
        if (opened) launcher = "NoLaunch";
        else log.warn(`${mode}: the hub could not open the game at its menu; RLBot opens it`);
      }
    } else if (mode === "freeplay") {
      // free play counts through our BakkesMod plugin: BakkesMod has to run (the game's own way to start it)
      const bp = mainGet("bakkesProcess");
      const proc = typeof bp === "function" ? safe("bakkesProcess", () => bp("BoostHub training: free play"), null) : null;
      if (proc && typeof proc.isRunning === "function" && typeof proc.start === "function" && (await proc.isRunning("BakkesMod.exe")) === false) await proc.start();
    }
    const dir = path.join(os.tmpdir(), "boosthub-training");
    fs.mkdirSync(dir, { recursive: true });
    const id = `${mode}-${Date.now()}`;
    const files = { spec: path.join(dir, `${id}.json`), out: path.join(dir, `${id}-result.json`), live: path.join(dir, `${id}-live.json`) };
    const spec = { mode, rlbotDir: r.rlbotDir, serverPath: r.server.replace(/\\/g, "/"), launcher, map: mode === "freeplay" ? freeplayMap : "Stadium_P", matchLength: "FiveMinutes", bot: mode === "heatseeker" ? botFor(level, r.python, dir) : null, out: files.out, live: files.live };
    fs.writeFileSync(files.spec, JSON.stringify(spec, null, 1), "utf8");
    const env = hubEnv();
    const script = path.join(__dirname, "rlbot", "training_match.py");
    const child = spawn(r.python, [script, files.spec], { cwd: path.dirname(r.python), windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: env || process.env });
    Object.assign(heat, { child, files });
    const out = (buf) => String(buf).split(/\r?\n/).filter(Boolean).forEach((line) => log.info(`${mode}: ${line}`));
    child.stdout.on("data", out);
    child.stderr.on("data", out);
    child.on("error", (e) => {
      log.warn(`${mode} could not start:`, e && e.message);
      heat.error = "start";
    });
    child.on("exit", (code) => safe(`${mode} result`, () => heatOver(code)));
    log.info(mode === "heatseeker" ? `heatseeker: ${level} against BoostHub's Heatseeker bot (${launcher}${env ? ", hub bot environment" : ""})` : `free play: starting (${launcher})`);
  }

  const liveTimer = setInterval(() => {
    if (!heat.child || !heat.files) return;
    try {
      const v = JSON.parse(fs.readFileSync(heat.files.live, "utf8"));
      if (v && JSON.stringify(v) !== JSON.stringify(heat.live)) {
        heat.live = v;
        push("heat", { ...v, level: heat.level });
      }
    } catch (e) {
      // not written yet
    }
  }, 1000);
  if (liveTimer && typeof liveTimer.unref === "function") liveTimer.unref();

  function heatOver(code) {
    const files = heat.files;
    const level = heat.level;
    const mode = heat.mode;
    const started = heat.startedState;
    heat.child = null;
    let res = null;
    try {
      res = files ? JSON.parse(fs.readFileSync(files.out, "utf8")) : null;
    } catch (e) {
      res = null;
    }
    if (files) for (const f of Object.values(files)) fs.rm(f, { force: true }, () => {});
    if (mode === "freeplay") {
      const up = !!(res && res.completed);
      if (!up) log.warn(`free play did not start (code ${code})${res && res.error ? ": " + res.error : ""}`);
      push("freeplay", { stage: up ? "up" : "failed", error: res && res.error });
      return;
    }
    const state = ctx.game.state();
    if (!res || !state || state !== started || !on(state)) {
      log.warn(`heatseeker ended (code ${code}) without a result for this career`);
      heat.live = { stage: "failed" };
      push("heat", { stage: "failed", level, error: res && res.error });
      return;
    }
    applyHeat(state, level, res);
  }

  /** a Heatseeker match's result into the career (also the tests' way in) */
  function applyHeat(state, level, res) {
    const d = store.get(state);
    const u = userOf(state);
    const gf = Number(res.for) || 0;
    const ga = Number(res.against) || 0;
    if (!res.completed) {
      note(d, { date: state.currentDate, kind: "heat", level, for: gf, against: ga, xp: 0, left: true });
      d.last = { kind: "heat", level, for: gf, against: ga, left: true, date: state.currentDate };
      heat.live = { stage: "left" };
      push("heat", { stage: "left", level, error: res.error || null });
      save();
      return d.last;
    }
    const grade = M.heatGrade(gf, ga);
    const was = M.heatOpen(d.heat);
    const r = M.heatRecord(d.heat[level], gf, ga, state.currentDate);
    d.heat[level] = r.record;
    const now = M.heatOpen(d.heat);
    const opened = M.HEAT_ORDER.find((l) => now[l] && !was[l]) || null;
    dayOf(state, d).heat++;
    d.totals.heatPlayed = (Number(d.totals.heatPlayed) || 0) + 1;
    if (gf > ga) weekOf(state, d).heatWins++;
    const g = grant(state, d, M.heatXp(grade, level, scale()), "training: Heatseeker");
    if (u) ctx.career.nudge(u, { fatigue: M.RULES.heatFatigue }, "training: Heatseeker");
    d.last = { kind: "heat", level, for: gf, against: ga, grade, xp: g.got, capped: g.capped, pb: r.pb, opened, overtime: !!res.overtime, date: state.currentDate };
    note(d, { date: state.currentDate, kind: "heat", level, for: gf, against: ga, grade, xp: g.got, pb: r.pb });
    if (u && gf > ga && r.record.wins === 1) ctx.career.remember({ type: "training.heat-first-win", text: `${u.name} beat the ${level} bot at Heatseeker ${gf}-${ga}`, players: [u.id], data: { level, for: gf, against: ga } });
    const LEVEL = { easy: { de: "leicht", en: "easy" }, medium: { de: "mittel", en: "medium" }, hard: { de: "schwer", en: "hard" } };
    const word = LEVEL[level] ? T(LEVEL[level]) : "";
    ctx.career.mail(
      {
        title: T({ de: "Training: Heatseeker gegen den Heatseeker-Bot ({level}), {for}:{against} (Note {grade})", en: "Training: Heatseeker against the Heatseeker bot ({level}), {for}-{against} (grade {grade})" }, { level: word, for: gf, against: ga, grade }),
        body:
          T({ de: "+{xp} XP", en: "+{xp} XP" }, { xp: g.got }) +
          (g.capped ? " " + T({ de: "(Tageslimit erreicht)", en: "(daily limit reached)" }) : "") +
          (r.pb ? "\n" + T({ de: "Neuer Bestwert auf dieser Stufe.", en: "A new best on this level." }) : "") +
          (opened ? "\n" + T({ de: "Neue Stufe offen: {level}.", en: "New level open: {level}." }, { level: T(opened === "hard" ? LEVEL.hard : LEVEL.medium) }) : ""),
      },
      state
    );
    checkGoals(state, d);
    heat.live = { stage: "done" };
    push("heat", { stage: "done", level, result: d.last });
    save();
    log.info(`heatseeker ${level}: ${gf}-${ga}, grade ${grade}, ${g.got} XP`);
    return d.last;
  }

  // ------------------------------------------------------------------ the club's weekly drill

  let drillBonus = null; // the factor while the game's applyDrillSession runs for a result of ours

  ctx.career.modify(
    "training",
    (player, gain) => {
      if (drillBonus == null || !(Number(gain) > 0)) return gain;
      const state = ctx.game.state();
      if (!state || !player || player.id !== state.userPlayerId) return gain;
      return gain * drillBonus;
    },
    "training: personal best"
  );

  function drillOrder(state) {
    const order = league("DRILL_ORDER");
    const open = league("drillOpen");
    const list = Array.isArray(order) ? order.slice() : [];
    return typeof open === "function" ? list.filter((k) => safe("drillOpen", () => !!open(k), true)) : list;
  }
  function owned(state) {
    const fn = league("drillsOwned");
    const r = typeof fn === "function" ? safe("drillsOwned", () => fn(state), null) : null;
    return Array.isArray(r) ? r : Array.isArray(state.drillsOwned) ? state.drillsOwned.concat(["rings"]) : ["rings"];
  }
  function drillName(kind) {
    const names = league("DRILL_NAMES");
    try {
      return (names && names[kind]) || kind;
    } catch (e) {
      return kind;
    }
  }
  function mapOf(state, session) {
    const byId = league("drillMap");
    const of = league("drillMapOf");
    const m = session && session.map && typeof byId === "function" ? safe("drillMap", () => byId(session.map), null) : null;
    if (m && m.kind === session.kind) return m;
    return typeof of === "function" ? safe("drillMapOf", () => of(state, session && session.kind), null) : null;
  }

  // ---- the drill level: which map a drill suggests when the player picked none. The game goes by the career rating
  // (league.js suggestedLevel: 85+ Hard, 75+ Medium), so a player at a top club got "Hard" on every drill however
  // well he plays them. "By your results" (the setting "Drill level") starts each drill on its easy map and moves up
  // once a level was played at B or better (model.drillLevel). A map the player picked himself always stays.
  const byResults = (state) => on(state) && setting("level") !== "rating";
  function mapsOfKind(kind) {
    const f = league("mapsFor");
    if (typeof f === "function") return safe("mapsFor", () => f(kind) || [], []);
    const all = league("drillMaps");
    const list = typeof all === "function" ? safe("drillMaps", () => all() || [], []) : [];
    return list.filter((m) => m && m.kind === kind);
  }
  /** the best grade played on each level's map of a drill: the record book and the game's own drill log. Played, not
   * simulated: a simulated B would open the next level for a player who never drove this one */
  function bestByLevel(state, kind) {
    const maps = mapsOfKind(kind);
    const d = store.get(state);
    const best = {};
    const add = (mapId, grade) => {
      const m = maps.find((x) => x && x.id === mapId);
      if (m && m.difficulty) best[m.difficulty] = M.betterGrade(best[m.difficulty], grade);
    };
    for (const m of maps) {
      const rec = m && d.book && d.book[m.id];
      if (!rec) continue;
      if (rec.best) add(m.id, rec.best.grade);
      for (const e of rec.last || []) add(m.id, e && e.grade);
    }
    for (const e of Array.isArray(state.drillLog) ? state.drillLog : []) if (e && e.kind === kind && !e.simulated) add(e.map, e.grade);
    return best;
  }
  const levelOf = (state, kind) => M.drillLevel(bestByLevel(state, kind));
  /** without a drill (the training view's one "level"): the lowest of the drills the player has */
  function lowestLevel(state) {
    const levels = owned(state).map((k) => M.DRILL_LEVELS.indexOf(levelOf(state, k)));
    return M.DRILL_LEVELS[levels.length ? Math.max(0, Math.min(...levels)) : 0];
  }
  let levelKind = null; // the drill the game's drillMapOf asks about (its suggestedLevel has no drill of its own)
  if (ctx.hooks.has("league:suggestedLevel")) {
    if (ctx.hooks.has("league:drillMapOf")) {
      ctx.hooks.around("league:drillMapOf", (next, state, kind, ...rest) => {
        const outer = levelKind;
        levelKind = kind;
        try {
          return next(state, kind, ...rest);
        } finally {
          levelKind = outer;
        }
      });
    }
    ctx.hooks.around("league:suggestedLevel", (next, state, ...rest) => {
      const game = next(state, ...rest);
      if (!byResults(state)) return game;
      return safe("drill level", () => (levelKind ? levelOf(state, levelKind) : lowestLevel(state)), game);
    });
    // the map list's "Suggested for you": per drill, as drillMapOf picks it (the game marks one level for all)
    if (ctx.hooks.has("league:drillTrainingView")) {
      ctx.hooks.after("league:drillTrainingView", (view, args) => {
        const state = args && args[0];
        if (!view || !Array.isArray(view.maps) || !byResults(state)) return undefined;
        return safe(
          "suggested maps",
          () => {
            const level = {};
            const of = (kind) => (level[kind] = level[kind] || levelOf(state, kind));
            return { ...view, maps: view.maps.map((m) => (m && m.kind ? { ...m, suggested: !!m.available && m.difficulty === of(m.kind) } : m)) };
          },
          undefined
        );
      });
    }
  } else log.warn("the game has no suggestedLevel: drills keep the game's level");

  // ---- drills any day: the first of the week is the club's (the game's own rules: form, trust, the squad),
  // every one after it is your own training: a share of the XP, within the day's limit. The game's drillWeek says
  // "not done" to its screen and its drill start; its own result, the simulation and the kickoff strats read
  // the real week (raw), so nothing of the club's weekly drill comes twice.
  let raw = 0;
  const realWeek = (state) => {
    const f = league("drillWeek");
    if (typeof f !== "function") return null;
    raw++;
    try {
      return f(state);
    } finally {
      raw--;
    }
  };
  const anytime = (state) => on(state) && setting("anytime") !== false;
  if (ctx.hooks.has("league:drillWeek")) {
    ctx.hooks.around("league:drillWeek", (next, state, ...rest) => {
      const w = next(state, ...rest);
      if (raw || !w || !w.done || !anytime(state)) return w;
      return { ...w, done: false, clubDone: true };
    });
    for (const id of ["league:simulateDrill", "league:requestKickoffStrat", "league:kickoffBookView"]) {
      if (!ctx.hooks.has(id)) continue;
      ctx.hooks.around(id, (next, ...args) => {
        raw++;
        try {
          return next(...args);
        } finally {
          raw--;
        }
      });
    }
  }

  // ---- simulating with your own best result. The game rolls a grade from the career rating and only lifts it to one
  // below the best grade in its drill log on that very map. So an A on the easy map moved the player up to the medium
  // one, and simulating there gave a D or an F; and a drill played after the club's (your own training) is not in the
  // game's log at all. Here the grade is at least what the player has played himself (model.simGrade); it still
  // counts for half, as simulated drills do in the game.
  let simBest = null; // the grade the running simulation gets at least
  /** what bestPlayedGrade has to say for the game to arrive at `grade`: it goes one down from there. Above an A there
   * is no grade: a name the game's list does not have (index -1) lands on the first one, the A */
  const oneAbove = (grade) => M.GRADES[M.GRADES.indexOf(grade) - 1] || "A+";
  if (ctx.hooks.has("league:simulateDrill") && ctx.hooks.has("league:bestPlayedGrade")) {
    ctx.hooks.around("league:bestPlayedGrade", (next, ...args) => (simBest ? oneAbove(simBest) : next(...args)));
    ctx.hooks.around("league:simulateDrill", (next, state, kind, mapId, ...rest) => {
      const best = on(state) && setting("simulate") !== "game" ? safe("simulated grade", () => {
        const map = mapOf(state, { kind, map: mapId });
        return map ? M.simGrade(bestByLevel(state, kind), map.difficulty) : null;
      }, null) : null;
      if (!best) return next(state, kind, mapId, ...rest);
      const mails = new Set(state.inbox || []);
      let out;
      simBest = best;
      try {
        out = next(state, kind, mapId, ...rest);
      } finally {
        simBest = null;
      }
      safe("simulated drill", () => simSaid(state, out && out.result, best, mails), null);
      return out;
    });
  } else log.warn("the game has no simulateDrill/bestPlayedGrade: simulated drills keep the game's grade");
  /** the mail of a simulation says "your best run ({grade}), one grade down": here it is the grade itself */
  function simSaid(state, result, best, before) {
    if (!result || !result.playedBest) return;
    const said = result.playedBest;
    result.playedBest = best;
    const tl = league("tl");
    const lead = typeof tl === "function" ? tl("Graded on your best run on this map ({grade}), one grade down.", { grade: said }) : null;
    if (!lead) return;
    const now = T({ de: "Deine besten Läufe in diesem Drill reichen auf dieser Map für die Note {g}.", en: "Your best runs in this drill are good for grade {g} on this map." }, { g: best });
    for (const m of state.inbox || []) if (m && !before.has(m) && typeof m.body === "string") m.body = m.body.replace(lead, () => now);
  }

  // ---- the squad's drill times as fast as the mates play in matches (pace.js). The game's drill board reads each
  // mate's career rating once, when a drill starts (main.js rivals: playerPhotos(), then playerById per mate). While
  // that runs, and only then, playerById hands the board a copy of each mate with the rating of his match pace.
  // Nothing is saved: the career's ratings stay as they are.
  const pace = require("./pace");
  if (ctx.hooks.has("main:playerPhotos") && ctx.hooks.has("league:playerById")) {
    let drop = null;
    ctx.hooks.around("main:playerPhotos", (next, ...args) => {
      const out = next(...args);
      if (drop || setting("squadPace") === false) return out;
      const limit = Error.stackTraceLimit;
      let fromDrill = false;
      try {
        Error.stackTraceLimit = 40;
        fromDrill = /[\\/]drills\.js[:)]/.test(String(new Error().stack || ""));
      } catch (e) {
        fromDrill = false;
      } finally {
        Error.stackTraceLimit = limit;
      }
      const state = fromDrill ? ctx.game.state() : null;
      if (!state || !on(state)) return out;
      safe("drill pace", () => {
        const diff = league("difficultyOf");
        const bot = league("botRating");
        const d = typeof diff === "function" ? diff(state) : null;
        const team = (state.teams || []).find((t) => t && t.id === state.userTeamId);
        const mates = new Set(team && Array.isArray(team.playerIds) ? team.playerIds.filter((id) => id !== state.userPlayerId) : []);
        const seen = new Map();
        const said = [];
        drop = ctx.hooks.around("league:playerById", (go, st, id, ...rest) => {
          const p = go(st, id, ...rest);
          if (st !== state || !p || !mates.has(p.id) || typeof p.rating !== "number") return p;
          if (!seen.has(p.id)) {
            const plays = typeof bot === "function" ? safe("bot rating", () => bot(p.rating, d), null) : null;
            const r = pace.drillRating(plays, d && d.id);
            seen.set(p.id, r);
            if (r != null) said.push(`${p.name} ${p.rating}->${r} (plays ${Math.round(plays * 10) / 10})`);
          }
          const r = seen.get(p.id);
          return r == null ? p : { ...p, rating: r };
        });
        // the board is built in one go: the hook goes once the drill start yields
        queueMicrotask(() => {
          const off = drop;
          drop = null;
          if (typeof off === "function") off();
          if (said.length) log.info(`drill pace (${(d && d.id) || "?"}): ${said.join(", ")}`);
        });
      }, null);
      return out;
    });
  } else log.warn("drill pace: the game has no playerPhotos/playerById hook point: the squad keeps the game's drill times");

  if (ctx.hooks.has("league:applyDrillSession")) {
    ctx.hooks.around("league:applyDrillSession", (next, state, session, ...rest) => {
      if (!on(state) || !session || typeof session !== "object") return next(state, session, ...rest);
      const d = store.get(state);
      const map = mapOf(state, session);
      const pre = M.drillEntry(session, map ? { map: map.id } : null, state.currentDate);
      const verdict = M.drillVerdict(d.book, pre);
      const week = realWeek(state);
      if (week && week.done && anytime(state)) return safe("own drill", () => ownDrill(state, d, session, map, verdict), null);
      drillBonus = M.drillBonus(verdict);
      let result;
      raw++;
      try {
        result = next(state, session, ...rest);
      } finally {
        raw--;
        drillBonus = null;
      }
      if (result && typeof result === "object") safe("drill record", () => afterDrill(state, d, session, result, verdict, map));
      return result;
    });
  } else log.warn("the game has no applyDrillSession: drill records are off");

  /** a drill after the club's weekly one: your own training (XP within the day's limit, a little load, the record) */
  function ownDrill(state, d, session, map, verdict) {
    if (!owned(state).includes(session.kind)) return null;
    const best = session.best && typeof session.best === "object" ? session.best : null;
    const grade = best && M.HEAT_XP[best.grade] != null ? best.grade : "F";
    const xpFn = league("drillXp");
    const full = typeof xpFn === "function" ? Number(safe("drillXp", () => xpFn(grade, session.kind, map), 0)) || 0 : { A: 200, B: 140, C: 90, D: 50, F: 20 }[grade];
    const g = grant(state, d, Math.round(full * M.EXTRA_DRILL * M.drillBonus(verdict)), "training: an own drill");
    const u = userOf(state);
    if (u) ctx.career.nudge(u, { fatigue: M.RULES.heatFatigue }, "training: an own drill");
    const result = { grade, best, beaten: 0, tied: 0, of: 0, trust: 0, form: 0, xp: g.got, rank: 1, map: map && map.id, own: true, capped: g.capped };
    afterDrill(state, d, session, result, verdict, map);
    if (d.last) Object.assign(d.last, { own: true, capped: g.capped });
    log.info(`own drill ${session.kind}: grade ${grade}, ${g.got} XP${g.capped ? " (daily limit)" : ""}`);
    save();
    return result;
  }

  function afterDrill(state, d, session, result, verdict, map) {
    const e = M.drillEntry(session, { map: result.map || (map && map.id), grade: result.grade }, state.currentDate);
    d.book = M.recordDrill(d.book, e);
    const w = weekOf(state, d);
    if (!w.drillGrade || "ABCDF".indexOf(e.grade) < "ABCDF".indexOf(w.drillGrade)) w.drillGrade = e.grade;
    d.streak = M.trainedOn(d.streak, state.currentDate);
    let opened = null;
    if (setting("unlock") !== false) {
      const u = M.unlockStep(d.unlock.points, e.grade, drillOrder(state), owned(state));
      d.unlock.points = u.points;
      if (u.open) {
        opened = u.open;
        const list = Array.isArray(state.drillsOwned) ? state.drillsOwned : (state.drillsOwned = []);
        if (!list.includes(u.open)) list.push(u.open);
        const name = drillName(u.open);
        ctx.career.mail(
          {
            title: T({ de: "Neuer Drill freigeschaltet: {name}", en: "New drill unlocked: {name}" }, { name }),
            body: T({ de: "Durch deine Leistung im Training freigeschaltet, ganz ohne Kauf. Ab nächster Woche kannst du ihn als Drill der Woche wählen.", en: "Unlocked by how you trained, without buying it. Pick it as your drill of the week from next week on." }),
          },
          state
        );
        const u2 = userOf(state);
        ctx.career.remember({ type: "training.drill-unlocked", text: `${u2 ? u2.name : "The user"} unlocked the ${u.open} drill by training`, players: u2 ? [u2.id] : [], data: { kind: u.open } });
      }
    }
    const old = verdict.old;
    d.last = {
      kind: "drill",
      drill: e.kind,
      drillName: drillName(e.kind),
      map: e.map,
      mapName: map && map.name,
      grade: e.grade,
      seconds: e.seconds,
      score: e.score,
      total: e.total,
      pb: verdict.pb,
      first: verdict.first,
      oldSeconds: old ? old.seconds : null,
      oldScore: old ? old.score : null,
      xp: Number(result.xp) || 0,
      opened,
      openedName: opened ? drillName(opened) : null,
      date: state.currentDate,
    };
    note(d, { date: state.currentDate, kind: "drill", drill: e.kind, map: e.map, grade: e.grade, seconds: e.seconds, score: e.score, pb: verdict.pb, xp: Number(result.xp) || 0 });
    checkGoals(state, d);
    push("drill", d.last);
  }

  // buying a drill stays the shortcut, at a price a young player can pay (the setting "Drill prices")
  const PRICE = { game: 1, half: 0.5, low: 0.25 };
  if (ctx.hooks.has("league:drillPrice")) {
    ctx.hooks.around("league:drillPrice", (next, state, kind, ...rest) => {
      const price = next(state, kind, ...rest);
      const f = PRICE[setting("prices")] != null ? PRICE[setting("prices")] : PRICE.low;
      if (!on(state) || !(Number(price) > 0) || f === 1) return price;
      return Math.max(500, Math.round((price * f) / 500) * 500);
    });
  }

  // ------------------------------------------------------------------ the window

  const HEAT_WHY = {
    career: { de: "Nur in einer Spielerkarriere.", en: "Only in a player career." },
    running: { de: "Es startet gerade schon etwas.", en: "Something is starting already." },
    locked: { de: "Diese Stufe ist noch zu: gewinne zuerst gegen den leichteren Bot.", en: "This level is still locked: beat the easier bot first." },
    busy: { de: "Gerade läuft ein Match oder ein Drill.", en: "A match or a drill is running right now." },
    rlbot: { de: "RLBot des Hubs wurde nicht gefunden. Öffne Setup und installiere die Bots.", en: "The hub's RLBot was not found. Open Setup and install the bots." },
    normal: { de: "Rocket League ist normal geöffnet. Schliesse es: der Hub muss es für Bot-Matches selbst starten.", en: "Rocket League is open in normal mode. Close it: the hub has to start it for bot matches." },
    test: { de: "Nicht in einem Testlauf.", en: "Not in a test run." },
  };

  function view(state) {
    const d = store.get(state);
    const day = M.dayOf(d.day, state.currentDate);
    const w = weekOf(state, d);
    const st = bmStatus();
    const maps = Object.entries(d.book || {}).map(([id, m]) => {
      const dm = league("drillMap");
      const info = typeof dm === "function" ? safe("drillMap", () => dm(id), null) : null;
      return { id, name: (info && info.name) || id, kind: (m.best && m.best.kind) || (info && info.kind) || "", kindName: drillName((m.best && m.best.kind) || (info && info.kind) || ""), difficulty: info && info.difficulty, best: m.best, last: m.last, runs: m.runs };
    });
    const order = drillOrder(state);
    const own = owned(state);
    const next = order.find((k) => !own.includes(k)) || null;
    const level = Object.fromEntries(M.HEAT_ORDER.map((l) => [l, { ...(d.heat[l] || { played: 0, wins: 0, draws: 0, losses: 0, goals: 0, against: 0 }), open: M.heatOpen(d.heat)[l] }]));
    return {
      lang: lang(),
      today: state.currentDate,
      day: { xp: day.xp, cap: Math.round(M.RULES.dayCap * scale()), blocks: day.blocks, heat: day.heat },
      streak: { days: M.streak(d.streak, state.currentDate), best: (d.streak && d.streak.best) || 0, bonus: M.streakBonus(M.streak(d.streak, state.currentDate)) },
      freeplay: { ...fpNow(state), blockMs: M.RULES.blockMs, blockTouches: M.RULES.blockTouches, plugin: !!st, where: st ? st.where : null, setting: setting("freeplay") !== false },
      goals: goalsOf(state, d).map((g) => ({ ...g, ...M.goalProgress(g, w), claimed: w.done.includes(g.id), xp: Math.round(M.GOAL_XP * scale()) })),
      week: w,
      heat: { levels: level, running: !!heat.child, live: heat.live, level: heat.level },
      maps,
      unlock: { on: setting("unlock") !== false, points: d.unlock.points, of: M.RULES.unlockAt, next, nextName: next ? drillName(next) : null },
      totals: d.totals,
      log: d.log.slice(0, 15),
      last: d.last,
    };
  }

  const current = () => {
    const s = ctx.game.state();
    if (!on(s)) throw new Error("player-only");
    return s;
  };

  ctx.actions.register("view", () => view(current()));
  /** before a drill of the game starts (ui.js): never a reason not to try, the game says what it does not like */
  ctx.actions.register("drill-ready", async () => {
    const state = ctx.game.state();
    if (testRun() || !on(state) || state.pendingMatch != null || drillBusy() || heat.child) return { ok: true };
    const how = await link.ready().catch((e) => (log.warn("training: Rocket League could not be looked at:", e), "server"));
    if (how !== "server" && how !== "closed") log.info(`a drill starts in the open Rocket League: ${how}`);
    // closed: the drill opens it itself and sees to its display
    if (how === "server" || how === "linked") await display.prepare().catch((e) => log.warn("training: the game's display:", e));
    wearPreset();
    return { ok: true, how };
  });
  ctx.actions.register("heat-start", async (q) => {
    const r = await launch("heatseeker", q && q.level);
    if (r.ok === false && HEAT_WHY[r.error]) r.text = T(HEAT_WHY[r.error]);
    return r;
  });
  ctx.actions.register("freeplay-start", async () => {
    const r = await launch("freeplay");
    if (r.ok === false && HEAT_WHY[r.error]) r.text = T(HEAT_WHY[r.error]);
    return r;
  });
  ctx.actions.register("seen", () => {
    const state = current();
    store.get(state).last = null;
    return true;
  });

  /** what the game's training screen draws (the window's hooks are synchronous: everything is in the snapshot) */
  ctx.ui.snapshot((state) => {
    if (!on(state)) return null;
    const d = store.get(state);
    const day = M.dayOf(d.day, state.currentDate);
    const w = d.week && d.week.key === M.weekKey(state.currentDate) ? d.week : { freeplayMin: 0, heatWins: 0, drillGrade: null, done: [] };
    const u = userOf(state);
    const goals = M.weekGoals(M.weekKey(state.currentDate), u ? Number(u.id) || 0 : 0).map((g) => ({ ...g, ...M.goalProgress(g, w), claimed: (w.done || []).includes(g.id) }));
    const st = M.streak(d.streak, state.currentDate);
    const records = {};
    for (const [id, m] of Object.entries(d.book || {})) records[id] = { best: m.best, runs: m.runs, kind: m.best && m.best.kind };
    const order = safe("drill order", () => drillOrder(state), []);
    const own = safe("owned", () => owned(state), []);
    const next = order.find((k) => !own.includes(k)) || null;
    return {
      xp: day.xp,
      cap: Math.round(M.RULES.dayCap * scale()),
      blocks: day.blocks,
      streak: st,
      streakBonus: M.streakBonus(st),
      freeplay: { ...fpNow(state), blockMs: M.RULES.blockMs, blockTouches: M.RULES.blockTouches, on: setting("freeplay") !== false },
      goals,
      goalXp: Math.round(M.GOAL_XP * scale()),
      heat: Object.fromEntries(M.HEAT_ORDER.map((l) => [l, { ...(d.heat[l] || { played: 0, wins: 0, draws: 0, losses: 0 }), open: M.heatOpen(d.heat)[l], maxXp: M.heatXp("A", l, scale()) }])),
      blockXp: Math.round(M.RULES.blockXp * scale()),
      launching: heat.child ? { mode: heat.mode, level: heat.level, live: heat.live } : null,
      records,
      unlock: setting("unlock") !== false && next ? { next, points: d.unlock.points, of: M.RULES.unlockAt } : null,
      last: d.last,
      totals: d.totals,
      recent: d.log.slice(0, 6),
      today: state.currentDate,
      coach: (() => {
        try {
          const staff = ctx.services.get("player-staff");
          const m = staff && typeof staff.member === "function" ? staff.member("coach", state) : null;
          return m ? { name: m.name, tier: m.tier } : null;
        } catch (e) {
          return null;
        }
      })(),
      club: (() => {
        const w = realWeek(state);
        return w ? { done: !!w.done, grade: w.result && w.result.grade, kind: w.kind, name: w.name } : null;
      })(),
    };
  });

  // the free play line on the training screen, live (the window writes it into the screen without a redraw)
  let fpSent = "";
  const fpPush = setInterval(() => {
    const text = JSON.stringify(fpView);
    if (text === fpSent) return;
    fpSent = text;
    push("fp", fpView);
  }, 2000);
  if (fpPush && typeof fpPush.unref === "function") fpPush.unref();

  // tests and other features: a Heatseeker result without a match (the tests), free play now (tests)
  ctx.services.provide("training", {
    version: 1,
    /** the XP scale the user set (Settings → Training): co-op friends train by it too */
    scale: () => scale(),
    /** the day's training XP and its limit */
    today: (state) => safe("today", () => {
      const s = state || ctx.game.state();
      if (!on(s)) return null;
      const day = M.dayOf(store.get(s).day, s.currentDate);
      return { xp: day.xp, cap: Math.round(M.RULES.dayCap * scale()) };
    }, null),
    /** test hooks: never used by the app */
    _applyHeat: (state, level, res) => applyHeat(state, level, res),
    _freeplayTick: () => freeplayTick(),
  });

  log.info("ready");
  return {
    deactivate() {
      clearInterval(fpTimer);
      clearInterval(liveTimer);
      clearInterval(displayTimer);
      clearInterval(fpPush);
      // our own Heatseeker launcher (not the game): it ends by itself when the match ends; nothing is killed here
    },
  };
};
