"use strict";
// Ensure all Python child processes (start_match.py, pro_liveries.py, bots_relay.py) use UTF-8 on non-UTF-8 Windows locales (e.g. cp1251)
// so accented player names like "Zamué" never crash match launch with UnicodeEncodeError.
if (!process.env.PYTHONUTF8) process.env.PYTHONUTF8 = "1";
if (!process.env.PYTHONIOENCODING) process.env.PYTHONIOENCODING = "utf-8:replace";

/**
 * Bots (main process).
 *
 * Where the game builds a bot (main.js, RL Career Hub 0.2.0-beta.38):
 *   playMatchRlbot -> botCarFor(player, team, points, ...) -> botTomlFor(player, points, difficulty, "t<team>s<seat>")
 *   (rebuildTalkBots calls botTomlFor again between games after a team talk). botTomlFor turns the player's rating
 *   (engine.botRating(effRating + points, difficulty): the difficulty's botShift moves every bot) into a strength through
 *   setup/player-bots.js (playerStrength, switchStrengths, and strengthOn/formOn/worseOn for the Ripple stand-in) or
 *   main's own strengthForRating (Nexto), writes the bot's .bot.toml (and .relay.json for the hub's relay) and returns
 *   the toml's path. The human always plays for team 0, so "t0" cars are the user's team-mates (none when spectating).
 *
 * What this plugin does, only while botTomlFor builds one bot:
 *   - main:botTomlFor (around): works out the bot's plan (who it is, which team, chemistry, rival, strength offset);
 *     keeps one bot per player for the whole match (the "switching" bot system becomes "players": the player's own bot,
 *     the same at every kickoff); after the game has written the toml, puts our relay (relay/bots_relay.py) in front of
 *     the bot's command;
 *   - engine:botRating (around): adds the plan's points to the bot rating botTomlFor reads, so "sharper" / "later" stays
 *     on the game's calibrated ladder (without that hook: to the player-rating `points` botTomlFor gets);
 *   - the player-bots module's exports are wrapped (reversibly, removed on stop): playerStrength picks the bot by its
 *     own level first (tuning.js pickNative) and each strength handed out is made steady (tuning.js steady);
 *   - main:strengthForRating (around): the same for Nexto (steadyNexto).
 * Outside botTomlFor every call passes through untouched (the game's own screens use the same functions).
 *
 * The bot's command then runs as: RLBotServer -> our relay -> the game's command (its relay, or the bot) -> bot.
 *
 * Light bots (setting "lightBots"): on a slow PC our relay goes in front of every bot, also with every rule off, and
 * thins what reaches the bot (relay/light.py); every player keeps one bot all match, so no idle bots of a switching
 * group sit in memory. "auto" picks the level by the PC and the menu's performance mode (tuning.js lightLevel).
 *
 * Bot presets (presets.js, preset-store.js, the "Bot presets" page in the settings): a preset for every bot, the
 * user's team-mates or the opponents replaces the settings above for that side: the bot (auto or one of the eleven),
 * the strength (the player's own plus an offset, or a fixed rank that ignores the player), steadiness or handicaps set
 * by hand, team play and quick chat. The page's quick test arms a preset for the next Kick Off match only.
 *
 * BH_BrainV1 (brain.js SYSTEMS): BoostHub Brain as a fourth bot system, added to the hub's own list (league.js
 * BOT_SYSTEMS), so it is offered wherever V1 to V3 are. Without this plugin the hub plays its default for such a career.
 *
 * Original bots (setting "originalBots"): V1 to V3 exactly as RL Career Hub makes them, nothing of the above. Only the
 * quick test of a preset and BH_BrainV1 still go through us, and ranked keeps its relay as a mere observer.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const T = require("./tuning");
const P = require("./presets");
const BR = require("./brain");
const { createStore } = require("./preset-store");

const WRAPPED = ["playerStrength", "switchStrengths", "strengthOn", "formOn", "worseOn"];
const RELAY_DIR = path.join(__dirname, "relay");
const RELAY_SCRIPT = path.join(RELAY_DIR, "bots_relay.py");
const YIELD = ["early", "normal", "late"];
const AMOUNTS = ["off", "few", "normal", "many"];
/** where BoostHub Brain plays (setting "brainBot"): nowhere, where a bot preset picks it, or for a side */
const BRAIN_MODES = ["off", "presets", "mates", "opponents", "all"];
/** seconds a player must be clearly first before a team-mate leaves him the ball (as relay/rules.py MARGINS) */
const YIELD_MARGIN = { early: 0.1, normal: 0.25, late: 0.45 };

module.exports = function activate(ctx) {
  const log = ctx.log;
  const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

  function config() {
    const get = (k) => ctx.settings.get(k);
    const on = (k) => get(k) !== false;
    const pct = (k, d) => {
      const v = Number(get(k));
      return clamp01((Number.isFinite(v) ? v : d) / 100);
    };
    const pts = (k) => {
      const v = Number(get(k));
      return Number.isFinite(v) ? Math.max(-10, Math.min(10, v)) : 0;
    };
    const pick = (k, list, d) => (list.includes(get(k)) ? get(k) : d);
    /** a percent setting (0..200, 100 = as it is) as a factor */
    const scale100 = (k) => {
      const v = Number(get(k));
      return Number.isFinite(v) ? Math.max(0, Math.min(2, v / 100)) : 1;
    };
    const cfg = {
      steady: on("consistent"),
      amount: pct("consistency", 100),
      nativeFirst: on("nativeFirst"),
      oneBot: on("oneBot"),
      mates: pts("strengthMates"),
      opponents: pts("strengthOpponents"),
      coopMates: on("coopMates"),
      teamBots: on("teamBots"),
      rules: {
        noBump: on("noBump"),
        yieldBall: on("yieldBall"),
        yieldWhen: pick("yieldWhen", YIELD, "normal"),
        boostDiscipline: on("boostDiscipline"),
        passHelp: on("passHelp"),
        teamwork: on("teamwork"),
      },
      chatAmount: pick("chatAmount", AMOUNTS, "normal"),
      chatLanguage: pick("chatLanguage", ["game", "de", "en"], "game"),
      chatOpponents: get("chatOpponents") === true,
      chatPro: on("chatPro"),
      chatWhere: pick("chatWhere", ["game", "rlbot"], "game"),
      dayForm: pick("dayForm", Object.keys(T.FORM_STRENGTH), "normal"),
      light: lightNow(pick("lightBots", ["auto", ...T.LIGHT_LEVELS], "auto")),
      chem: on("chemistry"),
      chemAmount: pct("chemistryStrength", 100),
      rival: on("rival"),
      waitBots: on("waitBots"),
      // BoostHub Brain (brain.js): where it plays, its scales (1 = the tier's own) and the styles
      brain: {
        mode: pick("brainBot", BRAIN_MODES, "off"),
        temperature: scale100("brainTemperature"),
        reaction: scale100("brainReaction"),
        aim: scale100("brainAim"),
        styles: on("brainStyles"),
      },
    };
    // the presets of both sides for this match: a team's own first, then the one for every bot; a quick test wins
    let sides = { mates: null, opponents: null, ids: { mates: null, opponents: null } };
    try {
      sides = P.resolve(assignment(), (id) => store.get(id), testNow());
    } catch (e) {
      warnOnce("presets", e);
    }
    return { ...P.withPresets(cfg, sides), presets: sides };
  }

  // ---------------------------------------------------------------- bot presets

  /** the presets folder: <install>\bot-presets next to plugins\ and logs\ (outside the install: our files folder) */
  function presetsDir() {
    try {
      if (typeof process.resourcesPath === "string" && process.resourcesPath) {
        const root = path.resolve(process.resourcesPath, "..", "..");
        if (fs.existsSync(path.join(root, "core")) || fs.existsSync(path.join(root, "logs"))) return path.join(root, "bot-presets");
      }
    } catch (e) {
      // our own folder below
    }
    try {
      return path.join(ctx.filesDir, "bot-presets");
    } catch (e) {
      return null;
    }
  }
  const store = createStore(presetsDir());

  /** which preset each target has: { all, mates, opponents } (ids, "" = none) */
  function assignment() {
    const out = {};
    for (const t of P.TARGETS) {
      const v = ctx.settings.get(P.SETTING_OF[t]);
      out[t] = typeof v === "string" ? v : "";
    }
    return out;
  }

  // the quick test: a preset for one or both sides of the next Kick Off match, armed from the page
  const TEST_TTL = 30 * 60 * 1000;
  let testRun = null; // { mates, opponents, until, label }
  function testNow() {
    if (!testRun) return null;
    if (Date.now() > testRun.until) {
      testRun = null;
      return null;
    }
    const s = ctx.game.state();
    return s && s.kickoff ? testRun : null;
  }
  // the quick test's length: its Kick Off match carries the minutes; the career settings plugin sets Rocket League's
  // clock from it (a 5-minute match whose clock our BakkesMod plugin shortens). Outermost, before the core announces
  // the match.
  if (ctx.hooks.has("main:playMatch")) {
    ctx.hooks.around(
      "main:playMatch",
      (next, fixtureId, ...rest) => {
        const run = testNow();
        if (run && run.minutes) {
          try {
            const s = ctx.game.state();
            const fx = (s && Array.isArray(s.fixtures) ? s.fixtures : []).find((f) => f && f.id === fixtureId);
            if (fx && fx.kickoff) fx.rlcMinutes = run.minutes;
          } catch (e) {
            warnOnce("test length", e);
          }
        }
        return next(fixtureId, ...rest);
      },
      { priority: 2000, anyCareer: true }
    );
  }
  // one match only: the test is gone at the start of the match after its own (the game reports a Kick Off match as
  // finished once Rocket League has it, long before it is played, so "finished" cannot end it), or when the career
  // comes back, or after TEST_TTL
  ctx.events.on("game:match-starting", () => {
    if (!testRun) return;
    if (testRun.started) {
      log.info(`quick test over (${testRun.label})`);
      testRun = null;
    } else if (testNow()) testRun.started = true;
  });
  ctx.events.on("game:career-loaded", (e) => {
    if (testRun && e && e.state && !e.state.kickoff) {
      log.info(`quick test over: career loaded (${testRun.label})`);
      testRun = null;
    }
  });

  /** the light-bots level for the setting: "auto" by this PC and the menu's performance mode */
  function lightNow(setting) {
    let menuLite = false;
    try {
      menuLite = typeof ctx.settings.core === "function" && ctx.settings.core("lite") === true;
    } catch (e) {
      menuLite = false;
    }
    let threads = 0;
    let memGB = 0;
    try {
      threads = os.cpus().length;
      memGB = os.totalmem() / 1024 ** 3;
    } catch (e) {
      // unknown: only the setting and the menu's mode count
    }
    return T.lightLevel(setting, { threads, memGB, menuLite });
  }

  // ---------------------------------------------------------------- the game's parts

  const fromMain = (name) => {
    try {
      return ctx.game.get("main", name);
    } catch (e) {
      return undefined;
    }
  };
  const fromLeague = (name) => {
    try {
      const f = ctx.game.get("league", name);
      return typeof f === "function" ? f : null;
    } catch (e) {
      return null;
    }
  };

  /** setup/player-bots.js, as main.js requires it (the same module object) */
  function playerBots() {
    const req = fromMain("require");
    if (typeof req !== "function") return null;
    try {
      const m = req("./setup/player-bots");
      return m && typeof m === "object" && typeof m.playerStrength === "function" ? m : null;
    } catch (e) {
      return null;
    }
  }

  let pooled = null;
  function pooledSlope(pb) {
    if (pooled != null) return pooled;
    try {
      const data = pb && typeof pb.load === "function" ? pb.load() : null;
      pooled = T.pooledSlope(data && data.ladders && data.ladders.bots);
    } catch (e) {
      pooled = T.pooledSlope(null);
    }
    return pooled;
  }

  /** the Python the game runs its bots with (its own copy, under the game's resources) */
  function pythonExe() {
    const machine = fromMain("machine");
    const exe = machine && machine.python && machine.python.exe;
    if (typeof exe === "string" && exe && fs.existsSync(exe)) return exe;
    const res = typeof process.resourcesPath === "string" ? path.join(process.resourcesPath, "python", "python.exe") : "";
    return res && fs.existsSync(res) ? res : null;
  }

  // ---------------------------------------------------------------- who the bot is

  let current = null; // the bot botTomlFor is building right now

  function fixtureOf(state) {
    const id = state && state.pendingMatch;
    if (id == null) return null;
    return (Array.isArray(state.fixtures) ? state.fixtures : []).find((f) => f && f.id === id) || null;
  }

  /** what a directed relation scores, without creating an empty record for it */
  function rel(from, to) {
    const r = ctx.career.relations({ from, to })[0];
    return r && Number.isFinite(r.score) ? r.score : 0;
  }
  const chemWith = (userId, mateId) => T.chemistry(rel(mateId, userId), rel(userId, mateId));
  const rivalOf = (userId, id) => T.isRival(rel(userId, id), rel(id, userId));

  function playerById(state, id) {
    return (state.players || []).find((p) => p && p.id === id) || null;
  }

  /** the opponents' line-up for the pending match (the game's own pick), else the player's club */
  function opponentsOf(state, player, fx) {
    try {
      const side = fromLeague("userSideId");
      const team = fromLeague("teamById");
      const lineup = fromLeague("lineupFor");
      if (fx && side && team && lineup) {
        const mine = side(state, fx);
        const oppId = fx.homeId === mine ? fx.awayId : fx.homeId;
        const ids = lineup(state, team(state, oppId), fx);
        if (Array.isArray(ids) && ids.includes(player.id)) return ids;
      }
    } catch (e) {
      // the club's roster below
    }
    return (state.players || []).filter((p) => p && p.teamId === player.teamId && !p.retired).map((p) => p.id);
  }

  /**
   * `diff`: the difficulty the bot is built with. The co-op starts mark it, because their matches have no pending
   * fixture that says what they are: rlcRanked (a ranked match together: the MMR decides, like every ranked match),
   * rlcCoop (a career match together).
   */
  function plan(player, slot, cfg, diff) {
    const state = ctx.game.state();
    if (!player) return null;
    const team = Number((/^t(\d+)/.exec(String(slot || "")) || [])[1]);
    const fx = state ? fixtureOf(state) : null;
    const mate = team === 0 && !(fx && fx.spectating);
    // the strength settings are for the user's matches: not a match of two other clubs he watches, and not ranked / 6Mans / Road Cups
    // (the ranked / road-to-pro plugins bring their own MMR-calibrated strength)
    const isRankedLike = !!(fx && (fx.rlcRanked || fx.rlcSixMans || fx.rlcRoadCup)) || !!(diff && diff.rlcRanked);
    const own = !(fx && fx.spectating) && !isRankedLike;
    // the one AI beside two people carries more than one of two AIs: it gets what the opponents get on top
    const mateSteps = diff && diff.rlcCoop && cfg.coopMates ? Math.max(cfg.mates, cfg.opponents) : cfg.mates;
    const out = {
      name: player.name || String(player.id),
      team,
      mate,
      s: cfg.steady ? cfg.amount : 0,
      rating: 0, // bot-scale points (chemistry, the rival)
      steps: !own ? 0 : mate ? mateSteps : team === 1 ? cfg.opponents : 0, // points of the strength settings (tuning.withSteps)
      form: 0,
      note: "",
      fixed: null, // a bot-scale rating that replaces the game's (a preset that ignores the player's strength)
      cap: null, // the highest bot-scale rating (Nexto chosen by a preset: above its own level the game plays Ripple)
      bot: "auto", // a bot chosen by a preset
      teamOnly: mate && cfg.teamBots,
      manual: null, // handicaps set by hand (presets.js manualStrength)
      preset: "",
    };
    // RLCS / EWC pro events: no Quick Chat box and no banter. The bots' own lines follow the user's setting: every event of
    // a club career is one of these kinds, so switching them off here left the whole career silent (Jalon).
    const evObj = fx && Array.isArray(state?.events) ? state.events.find((e) => e && e.id === fx.eventId) : null;
    const isProTourney = Boolean(
      fx &&
        ((fx.rlcRoadCup && (fx.rlcRoadCup.official || fx.rlcRoadCup.ewc || fx.rlcRoadCup.tier === "A" || fx.rlcRoadCup.tier === "S")) ||
          (fx.rlcEvent && fx.rlcEvent.owner === "ewc") ||
          (evObj && ["open", "major", "lcq", "worlds", "ewc", "qualifier"].includes(evObj.kind)))
    );
    out.pro = isProTourney;
    out.noChat = isProTourney && !cfg.chatPro;
    const token = fx?.rlcRanked?.timeline || fx?.rlcSixMans?.timeline || fx?.rlcRoadCup?.timeline;
    if (token && /^[a-f0-9]{32}$/.test(token) && fx.lineups?.[fx.awayId]?.[0] === player.id)
      out.timeline = path.join(require("os").tmpdir(), "boosthub-" + token + ".json");
    if (!isProTourney && token && /^[a-f0-9]{32}$/.test(token))
      out.quick = path.join(os.tmpdir(), "boosthub-" + token + ".qc");
    let dayForm = cfg.dayForm;
    let chemOn = cfg.chem;
    let rivalOn = cfg.rival;
    // a preset for this side (the user's team is team 0, the other team 1)
    const preset = team === 0 ? cfg.presets && cfg.presets.mates : team === 1 ? cfg.presets && cfg.presets.opponents : null;
    if (preset) {
      const pp = P.planOf(preset, { mate, ranked: isRankedLike, scale: scaleNow() });
      Object.assign(out, { s: pp.s, rating: 0, steps: pp.rating, fixed: pp.fixed, bot: pp.bot, teamOnly: pp.teamOnly, manual: pp.manual });
      if (pp.bot === "nexto") out.cap = T.NEXTO_NATIVE;
      if (pp.bot === BR.ID) {
        // BoostHub Brain replaces the game's car in botCarFor; the game still builds its own bot first (auto)
        out.brainPreset = true;
        out.bot = "auto";
      }
      dayForm = pp.form;
      chemOn = pp.chemistry;
      rivalOn = pp.rival;
      const id = cfg.presets.ids[team === 0 ? "mates" : "opponents"];
      const nm = typeof preset.name === "string" ? preset.name : preset.name.en || preset.name.de;
      out.preset = `preset "${nm || id}"${id === "test" ? " (test)" : ""}`;
    }
    // the form of the day: once per match and player (the same at every kickoff and in every game of the series);
    // a ranked / 6Mans match brings its own MMR calibration
    if (dayForm !== "off" && fx && !isRankedLike && !(state && player.id === state.userPlayerId)) {
      const c = ctx.career.peekCondition(player);
      out.form = T.dayForm(`${fx.id}:${player.id}`, { mind: c.mind, fatigue: c.fatigue }, dayForm);
    }
    const career = state && !state.kickoff && ctx.career.isPlayer(state);
    const user = career ? ctx.career.player() : null;
    if (user && player.id !== user.id) {
      if (out.quick && mate) out.quickTilt = chemWith(user.id, player.id) < -10 || ctx.career.peekCondition(player).mind < -15;
      if (mate && chemOn) {
        const chem = chemWith(user.id, player.id);
        const c = ctx.career.peekCondition(player);
        const eff = T.mateEffect({ chem, mind: c.mind, fatigue: c.fatigue }, cfg.chemAmount);
        out.s = clamp01(out.s + eff.steady);
        out.rating += eff.rating;
        out.note = `chem ${chem > 0 ? "+" : ""}${chem}`;
      } else if (team === 1 && rivalOn) {
        const rivals = opponentsOf(state, player, fx).filter((id) => rivalOf(user.id, id));
        if (rivals.length) {
          out.s = 1;
          if (rivals.includes(player.id)) {
            out.rating += T.RIVAL_POINTS;
            out.note = "rival";
          } else out.note = "rival's team";
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- the strengths

  /** how late the bot itself sees the play, in ticks: the first strength handed out is the one it plays (then come its
   *  better and worse form) */
  function noteDelay(strength) {
    if (current && current.ownDelay == null && strength) current.ownDelay = Number(strength.delay) || 0;
  }
  /** `main`: the strength the bot plays (its hold, if any, goes to our relay); form / worse keep only what is random */
  function steadied(strength, ladder, pb, main = false) {
    if (!current || !strength) return strength;
    if (!(current.s > 0 || current.manual)) {
      if (main) noteDelay(strength);
      return strength;
    }
    try {
      // handicaps set by hand (a preset): the same for the strength and its form / worse, so the bot plays just that
      const kind = (ladder && ladder.kind === "ripple") || strength.blend != null || strength.temperature != null ? "ripple" : "pack";
      const out = current.manual ? P.manualStrength(strength, current.manual, kind) : T.steady(strength, ladder, current.s, { pooled: pooledSlope(pb) });
      if (main) noteDelay(out);
      if (out && out.hold > 0) {
        if (main && current.relay && current.hold == null) current.hold = out.hold;
        else if (main && !current.relay) {
          // without our relay nothing would hold it evenly: the game's random hesitating keeps the strength honest
          const { hold, ...rest } = out;
          return { ...rest, hesitate: Math.min(T.RELAY.hesitate[1], Math.round(((rest.hesitate || 0) + hold) * 100) / 100) };
        }
      }
      return out;
    } catch (e) {
      warnOnce("steady", e);
      return strength;
    }
  }
  function noteChange(label, before, after) {
    if (!current) return;
    const a = T.tag(before);
    const b = T.tag(after);
    const line = `${label ? label + " " : ""}${a === b ? a : `${a} -> ${b}`}`;
    if (!current.changes.includes(line)) current.changes.push(line);
  }
  const labelOf = (ladder) => (ladder && (ladder.name || ladder.folder)) || "";
  /** a playerStrength / switchStrengths entry: { id, ladder, strength, form, worse } */
  function steadyEntry(entry, pb, main) {
    if (!entry || typeof entry !== "object" || !entry.strength) return entry;
    const strength = steadied(entry.strength, entry.ladder, pb, main);
    noteChange(labelOf(entry.ladder) || entry.id, entry.strength, strength);
    return { ...entry, strength, form: steadied(entry.form, entry.ladder, pb), worse: steadied(entry.worse, entry.ladder, pb) };
  }

  /** the module's own function (under our wrapper) */
  const original = (pb, name) => (pb[name] && pb[name].botTuningOriginal) || pb[name];

  /**
   * Native level first: the bot whose own level is closest above the player's (tuning.js pickNative), from the bots
   * that are installed; for the user's team-mates only bots that learned team play, if so set. `entry` is the game's
   * pick (the player's own bot, or null). Returns the entry to use, null for Nexto (main.js then falls back to Nexto,
   * below rating 90), or `entry` itself to leave the game's pick.
   */
  function chooseBot(entry, args, pb) {
    const cfg = current.cfg;
    const teamOnly = !!current.teamOnly;
    const forced = current.bot && current.bot !== "auto" ? current.bot : null;
    const rating = Number(args[1]);
    if (!Number.isFinite(rating)) return entry;
    const data = typeof pb.load === "function" ? pb.load() : null;
    const ladders = data && data.ladders;
    const bots = (ladders && ladders.bots) || {};
    const ready = fromMain("botReady");
    // a preset's rank below the weakest the game builds (its floor, rating 40): the bot is built from its own
    // ladder's lower rungs (measured down to rating -70); Nexto has none, so it is left out there
    const floor = ladders && Number.isFinite(Number(ladders.floor)) ? Number(ladders.floor) : 40;
    const low = current.fixed != null && rating < floor;
    // the game's pick is a bot that only plays when a preset names it: another one takes the place
    const swap = !!entry && T.ONLY_BY_NAME.includes(entry.id) && forced !== entry.id;
    if (!cfg.nativeFirst && !teamOnly && !forced && !low && !swap) return entry;
    const strengthOn = original(pb, "strengthOn");
    const formOn = original(pb, "formOn");
    const worseOn = original(pb, "worseOn");
    const build = (id, ladder) =>
      low
        ? ((s) => ({ id, ladder, strength: s, form: s, worse: s }))(strengthOn(ladder, rating, P.DEEP_FLOOR, ladders.scale))
        : { id, ladder, strength: strengthOn(ladder, rating, ladders.floor, ladders.scale), form: formOn(ladder, rating, data), worse: worseOn(ladder, rating, data) };
    const bottom = (ladder) => {
      const r = ladder && Array.isArray(ladder.rungs) ? ladder.rungs[ladder.rungs.length - 1] : null;
      return r && Number.isFinite(r.rating) ? r.rating : floor;
    };
    // the bot a preset asks for: always that one (also above or below its own level), if it is installed
    if (forced === "nexto") {
      current.pick = low ? "Nexto (preset, at its weakest)" : "Nexto (preset)";
      return null; // main.js then plays Nexto (the rating is capped at its level, see engine:botRating)
    }
    if (forced) {
      const ladder = bots[forced];
      let ok = false;
      try {
        ok = !!ladder && typeof ready === "function" && !!ready(ladder);
      } catch (e) {
        ok = false;
      }
      if (ok) {
        current.pick = `${labelOf(ladder) || forced} (preset${low ? ", below the game's floor" : ""})`;
        if (entry && entry.id === forced && !low) return entry;
        return build(forced, ladder);
      }
      current.note = `${current.note ? current.note + ", " : ""}preset bot ${forced} not installed`;
      if (!cfg.nativeFirst && !teamOnly && !low && !swap) return entry;
    }
    const candidates = low ? [] : [{ id: "nexto", native: T.NEXTO_NATIVE }];
    for (const [id, ladder] of Object.entries(bots)) {
      if (T.ONLY_BY_NAME.includes(id)) continue;
      const native = T.nativeLevel(ladder);
      let ok = false;
      try {
        ok = typeof ready === "function" && !!ready(ladder);
      } catch (e) {
        ok = false;
      }
      // below the floor: only bots whose ladder reaches that low
      if (ok && native != null && (!low || bottom(ladder) <= rating + 1)) candidates.push({ id, native });
    }
    let own = entry && !swap ? entry.id : null;
    // a team-mate whose own bot did not learn team play: a team-trained bot of the same playstyle, where there is one
    if (teamOnly && own && !T.TEAM_TRAINED.includes(own) && typeof pb.switchGroup === "function") {
      const family = (pb.switchGroup(own) || []).filter((id) => T.TEAM_TRAINED.includes(id) && candidates.some((c) => c.id === id));
      if (family.length) own = family[0];
    }
    const id = T.pickNative(rating, candidates, { own, nativeFirst: cfg.nativeFirst || low || swap, teamOnly });
    if (!id || (entry && id === entry.id && !low)) return entry;
    if (id === "nexto") {
      // main.js plays Nexto only up to its own level; above that its fallback is Ripple 1.1 anyway
      if (rating > T.NEXTO_NATIVE) return entry;
      current.pick = "Nexto (native first)";
      current.nexto = true;
      return null;
    }
    const ladder = bots[id];
    if (!ladder || (typeof pb.reaches === "function" && !pb.reaches(ladder, rating))) return entry;
    current.pick = low
      ? `${labelOf(ladder) || id} (below the game's floor)`
      : `${labelOf(ladder) || id} (${entry ? `instead of ${labelOf(entry.ladder) || entry.id}` : "native first"})`;
    return build(id, ladder);
  }

  const transforms = {
    playerStrength: (r, args, pb) => {
      let entry = r;
      if (!current.chosen) {
        current.chosen = true; // once per bot: botTomlFor asks once, for the bot it plays
        try {
          entry = chooseBot(r, args, pb);
        } catch (e) {
          warnOnce("native", e);
          entry = r;
        }
      }
      return steadyEntry(entry, pb, true);
    },
    switchStrengths: (r, _args, pb) => {
      if (!Array.isArray(r)) return r;
      // the bots a player switches between all start with the match: none that only plays by name, unless it is the only one
      const quick = r.filter((e) => !e || !T.ONLY_BY_NAME.includes(e.id) || e.id === current.bot);
      return (quick.length ? quick : r).map((e) => steadyEntry(e, pb, false));
    },
    // the Ripple stand-in (strengthOn) and its form / worse
    strengthOn: (r, args, pb) => {
      const out = steadied(r, args[0], pb, true);
      noteChange(`stand-in ${labelOf(args[0])}`.trim(), r, out);
      return out;
    },
    formOn: (r, args, pb) => steadied(r, args[0], pb),
    worseOn: (r, args, pb) => steadied(r, args[0], pb),
  };

  /** reversible wrappers on the module's exports; undone on stop */
  const wraps = [];
  let wrappedModule = null;
  function ensureWrapped() {
    if (wrappedModule) return true;
    const pb = playerBots();
    if (!pb) return false;
    for (const name of WRAPPED) {
      const fn = pb[name];
      if (typeof fn !== "function") continue;
      const wrapper = function (...args) {
        const r = fn.apply(this, args);
        if (!current || !live) return r;
        try {
          return transforms[name](r, args, pb);
        } catch (e) {
          warnOnce(name, e);
          return r;
        }
      };
      wrapper.botTuningOriginal = fn;
      pb[name] = wrapper;
      wraps.push({ pb, name, original: fn, wrapper });
    }
    wrappedModule = pb;
    log.info(`player-bots wrapped (${wraps.map((w) => w.name).join(", ")})`);
    return true;
  }
  let live = true;
  function unwrap() {
    live = false;
    for (const w of wraps.splice(0)) {
      // only put the original back if nobody wrapped on top of us since; else our wrapper stays, passing through
      if (w.pb[w.name] === w.wrapper) w.pb[w.name] = w.original;
    }
    wrappedModule = null;
  }

  const warned = new Set();
  function warnOnce(what, e) {
    if (warned.has(what)) return;
    warned.add(what);
    log.warn(`${what}: ${(e && e.message) || e}`);
  }

  // ---------------------------------------------------------------- the bot system of the match

  /** the Brain's entry (brain.js SYSTEMS) when the match plays on it, else null. `difficulty`: as the hub hands it to
   *  its bots (with botSystem); without one, the career open now */
  function brainSystem(difficulty) {
    let id = difficulty && typeof difficulty === "object" ? difficulty.botSystem : null;
    if (!id) {
      try {
        const of = fromLeague("botSystemOf");
        const state = ctx.game.state();
        const sys = of && state ? of(state) : null;
        id = sys ? sys.id : null;
      } catch (e) {
        id = null;
      }
    }
    return BR.systemOf(id);
  }
  /** V1 to V3 exactly as the hub makes them: the setting, unless the match is on the Brain or a preset's quick test */
  function originalBots(difficulty) {
    return ctx.settings.get("originalBots") === true && !testNow() && !brainSystem(difficulty);
  }
  /** our bot systems in the hub's own list, so every screen of the hub (and the save) takes them */
  const added = [];
  function addSystems() {
    const list = ctx.game.get("league", "BOT_SYSTEMS");
    if (!Array.isArray(list) || Object.isFrozen(list)) {
      log.warn(`BOT_SYSTEMS not found: ${BR.SYSTEMS.map((s) => s.name).join(", ")} cannot be chosen`);
      return;
    }
    for (const s of BR.SYSTEMS) {
      if (list.some((x) => x && x.id === s.id)) continue;
      const entry = {
        id: s.id,
        name: s.name,
        // read when it is shown, like the hub's own: the language can change
        get blurb() {
          return ctx.t(s.blurb);
        },
      };
      list.push(entry);
      added.push({ list, entry });
    }
  }
  function removeSystems() {
    for (const { list, entry } of added.splice(0)) {
      const i = list.indexOf(entry);
      if (i >= 0) list.splice(i, 1);
    }
  }
  addSystems();

  // ---------------------------------------------------------------- our relay in front of the bot

  /** does this bot need our relay: a steady hold, a rule or quick chat for it */
  function wantsRelay(cfg, p) {
    if (!p) return false;
    const r = cfg.rules;
    const teamRules = r.noBump || r.yieldBall || r.boostDiscipline || r.passHelp;
    const chat = cfg.chatAmount !== "off";
    // the spec is per toml, and Nexto's toml is shared by every car at the same strength (either team): whatever one
    // of them needs, the relay works out at run time which car is whose
    return !!p.quick || teamRules || r.teamwork || chat || p.s > 0 || !!p.manual || cfg.light !== "off" || !!readyBox(cfg) || ctx.settings.get("humanBots") !== false;
  }

  /** our BakkesMod plugin's link folder, for the bot's "started" / "loaded" lines (the first kickoff waits for them); null: off or no plugin */
  function readyBox(cfg) {
    if (!cfg.waitBots) return null;
    try {
      const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
      const dir = bm && typeof bm.linkDir === "function" ? bm.linkDir() : null;
      return typeof dir === "string" && dir ? dir : null;
    } catch (e) {
      return null;
    }
  }

  /** the game's toml rewritten to start our relay; the hub's own command goes into the spec. Returns a log word. */
  function chain(tomlPath, cfg, p) {
    if (typeof tomlPath !== "string" || !/\.bot\.toml$/i.test(tomlPath)) return "";
    const exe = pythonExe();
    if (!exe || !fs.existsSync(RELAY_SCRIPT)) return "";
    const text = fs.readFileSync(tomlPath, "utf8");
    const specPath = tomlPath.replace(/\.bot\.toml$/i, ".bots.json");
    const boot = T.pythonBoot(exe, RELAY_DIR, specPath);
    const out = T.chainToml(text, boot);
    if (!out) return "";
    let lang = "en";
    try {
      lang = T.chatLanguage(cfg.chatLanguage, ctx.game.language());
    } catch (e) {
      lang = T.chatLanguage(cfg.chatLanguage, "");
    }
    const spec = {
      v: 1,
      timeline: p.timeline,
      quick: p.quick,
      quickTilt: p.quickTilt,
      cmd: out.cmd,
      cwd: out.cwd,
      // people at that rank do not freeze: with the shaping on, no pauses of our own
      hold: p.hold > 0 && p.humanRank == null ? p.hold : 0,
      // a weak bot already sees the play late by its own strength: its rank's reaction is not put on top of that again
      // (only where the shaping stands in for pauses, the whole of it)
      human: p.humanRank != null ? { rank: p.humanRank, own: p.hold > 0 ? 0 : p.ownDelay || 0 } : null,
      rules: cfg.rules,
      chat: { amount: p.noChat ? "off" : cfg.chatAmount, lang, opponents: p.noChat ? false : cfg.chatOpponents, where: cfg.chatWhere, box: p.noChat ? null : chatBox(cfg), ranked: !p.pro && Boolean(p.timeline), tier: p.humanRank != null ? p.humanRank : (p.tier != null ? p.tier : 19) },
      ready: { box: readyBox(cfg) },
      // an arena with other boost pads than the usual: the learned bots get the field they know (relay/pads.py)
      pads: p.ownPads ? "own" : "usual",
      log: logFile(),
      perf: { level: cfg.light, label: `${p.name}${p.slot ? ` (${p.slot})` : ""}` },
    };
    fs.writeFileSync(specPath, JSON.stringify(spec, null, 1), "utf8");
    fs.writeFileSync(tomlPath, out.text, "utf8");
    return spec.hold > 0 ? `relay hold ${Math.round(spec.hold * 100)}%` : "relay";
  }

  /**
   * Rocket League's own bots for the lower ranks (setting "rlBots"): a bot whose strength stands for a rank below
   * the chosen one plays as one of the game's own bots instead (RLBot v5 spawns them: PsyonixBot with its skill;
   * the game's match starter and the co-op starter take type "psyonix"). Testers find them more like real low-rank
   * players than a strong bot held back. Which skill a rank gets is an estimate (nobody measured them against people):
   *   Bronze I-II Beginner, Bronze III-Silver II Rookie, Silver III-Gold II Pro, Gold III and up All-Star.
   * They wear the game's own cars (no club kit) and pass no relay (no quick chat, no team rules).
   */
  const RL_BOTS_BELOW = { off: 0, gold: 6, platinum: 9, diamond: 12 };
  function psyonixSkill(rankIndex) {
    if (rankIndex <= 1) return "Beginner";
    if (rankIndex <= 4) return "Rookie";
    if (rankIndex <= 7) return "Pro";
    return "AllStar";
  }
  if (ctx.hooks.has("main:botCarFor")) {
    ctx.hooks.around("main:botCarFor", (next, player, team, points, club, isHome, difficulty, ...rest) => {
      const car = next(player, team, points, club, isHome, difficulty, ...rest);
      if (!car || typeof car !== "object" || car.type !== "rlbot") return car;
      if (originalBots(difficulty)) return car;
      // BoostHub Brain where it is switched on (opt-in): before every other replacement
      try {
        const own = brainCar(car, player, points, difficulty);
        if (own) return own;
      } catch (e) {
        warnOnce("brain", e);
      }
      const fxCur = fixtureOf(ctx.game.state());
      if (fxCur?.rlcRanked?.timeline || fxCur?.rlcSixMans?.timeline || fxCur?.rlcRoadCup?.timeline) return car; // keep the input relay for Quick Chat
      const below = RL_BOTS_BELOW[String(ctx.settings.get("rlBots") || "off")] || 0;
      const community = ctx.settings.get("communityBots") !== false;
      if (!below && !community) return car;
      try {
        const botRating = ctx.game.get("league", "botRating");
        if (typeof botRating !== "function") return car;
        const est = P.rankOf({ rating: botRating(Number(points) || 0, difficulty) }, scaleNow());
        if (!est || !est.rank) return car;
        // a community bot for the middle ranks (Gold to Diamond), when one fits and is installed
        if (community && !(below && est.rank.i < below)) {
          const own = communityCar(car, est.rank, matchSize());
          if (own) return own;
        }
        if (!below || est.rank.i >= below) return car;
        const skill = psyonixSkill(est.rank.i);
        log.info(`rocket league bot: ${car.name} plays as the game's ${skill} bot (${est.rank.id})`);
        return { type: "psyonix", team: car.team, name: car.name, pid: car.pid, points: car.points, seat: car.seat, skill };
      } catch (e) {
        warnOnce("rl bots", e);
        return car;
      }
    });
  } else log.warn("main:botCarFor not found: Rocket League's own bots are not used for the lower ranks");

  // ---------------------------------------------------------------- community bots (community.js)

  const CB = require("./community");
  const V4_BRIDGE = path.join(__dirname, "v4", "v4run.py");
  const RLGYM_RUN = path.join(__dirname, "v4", "rlgym_run.py");
  /** where the community bots live on this PC: beside the game's own bots */
  function communityDir() {
    let base = "";
    try {
      base = require("electron").app.getPath("userData");
    } catch (e) {
      base = process.env.APPDATA ? path.join(process.env.APPDATA, "rl-career-hub") : "";
    }
    return base ? path.join(base, "rlbot", "boosthub-community") : "";
  }
  /** a bot is ready: its files are there, and the packages it needs */
  function communityReady(bot) {
    const dir = communityDir();
    if (!dir) return false;
    if (!fs.existsSync(path.join(dir, bot.id, "boosthub-source.json"))) return false;
    return !bot.pip.length || fs.existsSync(path.join(dir, `${bot.id}.deps`, "boosthub-deps.json"));
  }
  const communityInstalling = new Map(); // id -> { stage, error }
  function communityView() {
    return CB.CATALOG.map((b) => ({
      id: b.id,
      name: b.name,
      by: b.by,
      license: b.license,
      link: b.link,
      sizes: b.sizes,
      from: P.RANKS[b.ranks[0]] ? { id: P.RANKS[b.ranks[0]].id, name: P.RANKS[b.ranks[0]].name } : null,
      to: P.RANKS[b.ranks[1]] ? { id: P.RANKS[b.ranks[1]].id, name: P.RANKS[b.ranks[1]].name } : null,
      ready: communityReady(b),
      busy: communityInstalling.get(b.id) || null,
      pip: b.pip.length > 0,
    }));
  }
  /** the match's team size (ranked has its own; career matches are 3v3 unless the fixture says otherwise) */
  function matchSize() {
    try {
      const f = fixtureOf(ctx.game.state());
      return Number(f && f.teamSize) || 3;
    } catch (e) {
      return 3;
    }
  }
  /** the car of a community bot for this player, or null (none fits, none installed, no Python) */
  function communityCar(car, rank, size) {
    const ready = CB.CATALOG.filter(communityReady).map((b) => b.id);
    if (!ready.length) return null;
    const bot = CB.pickFor(rank.i, size, car.pid != null ? car.pid : car.name, ready);
    const python = pythonExe();
    if (!bot || !python) return null;
    const dir = communityDir();
    const tomls = path.join(dir, "tomls");
    fs.mkdirSync(tomls, { recursive: true });
    const slot = `${bot.id}-t${car.team}s${car.seat != null ? car.seat : 0}`;
    const file = path.join(tomls, `${slot}.bot.toml`);
    const text = CB.tomlFor(bot, {
      python,
      botDir: path.join(dir, bot.id),
      bridge: bot.kind === "v4" ? V4_BRIDGE : RLGYM_RUN,
      name: car.name,
      agentId: `boosthub/community/${slot}`,
    });
    fs.writeFileSync(file, text, "utf8");
    log.info(`community bot: ${car.name} plays as ${bot.name} (${rank.id}, ${size}v${size})`);
    return { ...car, botToml: file, community: bot.id };
  }
  /** install: the bot's files from GitHub, then the Python packages it needs (pip, into its own folder) */
  async function communityInstall(id) {
    const bot = CB.BY_ID.get(String(id));
    if (!bot) return { ok: false, why: "unknown bot" };
    if (communityInstalling.has(bot.id) && !communityInstalling.get(bot.id).error) return { ok: false, why: "busy" };
    const dir = communityDir();
    const python = pythonExe();
    if (!dir || !python) return { ok: false, why: "the game's Python is missing" };
    const busy = { stage: "files", error: null };
    communityInstalling.set(bot.id, busy);
    try {
      fs.mkdirSync(dir, { recursive: true });
      const { httpGet } = require("../../boot/self-update");
      const r = await CB.fetchFolder((u, o) => httpGet(u, o), bot, path.join(dir, bot.id));
      log.info(`community bot ${bot.name}: ${r.files} files (${Math.round(r.bytes / 1024)} KB)`);
      if (bot.pip.length) {
        busy.stage = "packages";
        const deps = path.join(dir, `${bot.id}.deps`);
        fs.rmSync(deps, { recursive: true, force: true });
        await new Promise((resolve, reject) => {
          const { spawn } = require("child_process");
          const child = spawn(python, ["-m", "pip", "install", "--disable-pip-version-check", "--no-input", "--target", deps, ...bot.pip], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
          let tail = "";
          const take = (d) => (tail = (tail + String(d)).slice(-1500));
          child.stdout.on("data", take);
          child.stderr.on("data", take);
          child.on("error", reject);
          child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`pip ended with ${code}: ${tail.split(/\r?\n/).filter(Boolean).slice(-2).join(" | ")}`))));
        });
        fs.writeFileSync(path.join(deps, "boosthub-deps.json"), JSON.stringify({ pip: bot.pip, at: new Date().toISOString() }), "utf8");
      }
      communityInstalling.delete(bot.id);
      return { ok: true };
    } catch (e) {
      busy.error = (e && e.message) || String(e);
      log.warn(`community bot ${bot.name}: ${busy.error}`);
      return { ok: false, why: busy.error };
    }
  }
  function communityRemove(id) {
    const bot = CB.BY_ID.get(String(id));
    const dir = communityDir();
    if (!bot || !dir) return { ok: false };
    for (const f of [bot.id, `${bot.id}.deps`, `${bot.id}.part`]) fs.rmSync(path.join(dir, f), { recursive: true, force: true });
    communityInstalling.delete(bot.id);
    return { ok: true };
  }
  ctx.actions.register("community.install", (p) => communityInstall(p && p.id));
  ctx.actions.register("community.remove", (p) => communityRemove(p && p.id));
  ctx.actions.register("community.state", () => ({ ok: true, list: communityView(), on: ctx.settings.get("communityBots") !== false }));

  // ---------------------------------------------------------------- BoostHub Brain (brain.js, brain/)

  /** each player's plan of the last botTomlFor (botCarFor builds the Brain's car from it) */
  const plans = new Map();
  /** where the Brain's bot.toml and profile of each car go: beside the community bots */
  function brainDir() {
    const c = communityDir();
    if (c) return path.join(path.dirname(c), "boosthub-brain");
    try {
      return path.join(ctx.filesDir, "brain");
    } catch (e) {
      return "";
    }
  }
  /** does the Brain play this player: the career's bot system, the setting's side, or a bot preset that picks it (setting not "off") */
  function brainWanted(cfg, p, team, system) {
    // chosen for the career: everybody, except where a preset names another bot
    if (system) return !(p && p.bot !== "auto");
    const mode = cfg.brain.mode;
    if (mode === "off") return false;
    if (p && p.brainPreset) return true;
    const mate = p ? p.mate : team === 0;
    return mode === "all" || (mode === "mates" && mate) || (mode === "opponents" && !mate);
  }
  /** the game's playstyle of a player ({ main, extra }), or null */
  function playstyleOf(player) {
    try {
      const pb = playerBots();
      const st = pb && typeof pb.playstyleFor === "function" ? pb.playstyleFor(player) : null;
      return st && typeof st === "object" && st.main ? st : null;
    } catch (e) {
      return null;
    }
  }
  /** the loadout file the game wrote for this car (its club kit), so the Brain wears it too */
  function loadoutOf(tomlPath) {
    try {
      const m = /^\s*loadout_file\s*=\s*"([^"]+)"/m.exec(fs.readFileSync(tomlPath, "utf8"));
      if (!m) return null;
      const file = path.isAbsolute(m[1]) ? m[1] : path.join(path.dirname(tomlPath), m[1]);
      return fs.existsSync(file) ? file : null;
    } catch (e) {
      return null;
    }
  }
  /** the car of BoostHub Brain for this player, or null (not wanted, no Python, no rank) */
  function brainCar(car, player, points, difficulty) {
    const p = player && player.id != null ? plans.get(String(player.id)) || null : null;
    const cfg = (p && p.cfg) || config();
    const system = brainSystem(difficulty);
    const script = (system && system.script) || BR.SCRIPT;
    if (!brainWanted(cfg, p, car.team, system)) {
      if (p && p.brainPreset) log.info(`brain: ${car.name}: a preset picks BoostHub Brain, but it is off (Settings → Bots)`);
      return null;
    }
    const python = pythonExe();
    const dir = brainDir();
    if (!python || !dir || !fs.existsSync(script)) {
      if (system) warnOnce("brain", new Error(`${system.name} cannot start (no Python or no files): the players' own bots play`));
      return null;
    }
    let rating = p && Number.isFinite(p.brainRating) ? p.brainRating : null;
    if (rating == null) {
      const botRating = ctx.game.get("league", "botRating");
      rating = typeof botRating === "function" ? botRating(Number(points) || 0, difficulty) : null;
    }
    const est = Number.isFinite(rating) ? P.rankOf({ rating }, scaleNow()) : null;
    if (!est || !est.rank) return null;
    fs.mkdirSync(dir, { recursive: true });
    const slot = `t${car.team}s${car.seat != null ? car.seat : 0}`;
    const id = player.id != null ? player.id : car.name;
    const profile = BR.profileFor({
      id,
      name: car.name,
      rankIndex: est.rank.i,
      playstyle: playstyleOf(player),
      styles: cfg.brain.styles,
      scale: { temperature: cfg.brain.temperature, reaction: cfg.brain.reaction, aim: cfg.brain.aim },
      decideHz: BR.decideHzFor(cfg.light),
      yieldMargin: YIELD_MARGIN[cfg.rules.yieldWhen] != null ? YIELD_MARGIN[cfg.rules.yieldWhen] : 0.25,
    });
    const profilePath = path.join(dir, `${slot}.profile.json`);
    fs.writeFileSync(profilePath, JSON.stringify(profile, null, 1), "utf8");
    const tomlPath = path.join(dir, `${slot}.bot.toml`);
    const loadout = typeof car.botToml === "string" ? loadoutOf(car.botToml) : null;
    fs.writeFileSync(tomlPath, BR.tomlFor({ python, script, profile: profilePath, name: car.name, agentId: `boosthub/brain/${slot}`, loadout }), "utf8");
    // our relay in front, like for every bot: team rules, quick chat, light bots; no hold and no human shaping
    // (the Brain has its own steady delay and aim)
    let relayed = "";
    if (p && p.relay) {
      try {
        relayed = chain(tomlPath, cfg, { ...p, hold: 0, humanRank: null, tier: est.rank.i, ownPads: true });
      } catch (e) {
        warnOnce("brain relay", e);
      }
    }
    log.info(`brain: ${car.name} plays as ${system ? system.name : BR.NAME} (${est.rank.id}, ${profile.style}${p && p.brainPreset ? ", preset" : ""}${relayed ? ", relay" : ""})`);
    return { ...car, botToml: tomlPath, brain: true };
  }

  /** our BakkesMod plugin's link folder, for the lines in Rocket League's own chat; null: RLBot's text instead */
  function chatBox(cfg) {
    if (cfg.chatAmount === "off" || cfg.chatWhere !== "game") return null;
    try {
      const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
      const dir = bm && typeof bm.linkDir === "function" ? bm.linkDir() : null;
      return typeof dir === "string" && dir ? dir : null;
    } catch (e) {
      return null;
    }
  }

  /** where the relay writes its few lines: our logs folder next to core.log (<install>\logs, as core/boot finds it) */
  function logFile() {
    try {
      const dir = path.resolve(process.resourcesPath, "..", "..", "logs");
      if (fs.existsSync(dir)) return path.join(dir, "bots-relay.log");
    } catch (e) {
      // no file then: the lines still go to the game's RLBot output
    }
    return null;
  }

  // ---------------------------------------------------------------- one line in the log per match

  let pending = [];
  let timer = null;
  let last = [];
  function record(p, slot) {
    if (!p) return;
    const changed = p.rating || p.steps || p.form || p.pick || p.relayed || p.preset || p.changes.some((c) => c.includes("->"));
    if (!changed) return;
    const parts = [];
    if (p.preset) parts.push(p.preset);
    if (p.note) parts.push(p.note);
    if (p.fixed != null) parts.push(`fixed ${p.fixed}`);
    if (p.form) parts.push(`form ${p.form > 0 ? "+" : ""}${p.form.toFixed(2)}${T.formWord(p.form) ? ` (${T.formWord(p.form)})` : ""}`);
    if (p.pick) parts.push(p.pick);
    if (p.steps) parts.push(`strength ${p.steps > 0 ? "+" : ""}${p.steps}`);
    if (p.rating) parts.push(`${p.rating > 0 ? "+" : ""}${p.rating} pts`);
    if (p.changes.length) parts.push(p.changes.join(", "));
    if (p.relayed) parts.push(p.relayed);
    pending.push(`${p.name} (${slot}): ${parts.join("; ")}`);
    if (!timer) timer = setTimeout(flush, 0); // every bot of a match is built in one go
  }
  function flush() {
    timer = null;
    if (!pending.length) return;
    last = pending;
    pending = [];
    log.info(`bots: ${last.join(" | ")}`);
  }

  /** once per match: the light-bots level and why (relay/light.py logs each bot's load to bots-relay.log) */
  let lightSaid = null;
  function sayLight(cfg) {
    const why = `${cfg.light}${ctx.settings.get("lightBots") === cfg.light ? "" : ` (auto: ${os.cpus().length} threads, ${Math.round(os.totalmem() / 1024 ** 3)} GB)`}`;
    if (why === lightSaid) return;
    lightSaid = why;
    log.info(`light bots: ${why}`);
  }

  // ---------------------------------------------------------------- the hooks

  // the rating effect goes onto the game's bot scale, right where botTomlFor reads it (engine.botRating); without that
  // hook, onto the player's rating points as a fallback (squeezed by the game, so weaker)
  const onBotScale = ctx.hooks.has(ctx.hooks.canonical("engine:botRating"));
  /** the ladders' scale ([[rating, theta], ...]) the form is counted on, when the game has it */
  function scaleNow() {
    try {
      const pb = playerBots();
      const data = pb && typeof pb.load === "function" ? pb.load() : null;
      const scale = data && data.ladders && data.ladders.scale;
      return Array.isArray(scale) ? scale : null;
    } catch (e) {
      return null;
    }
  }
  /**
   * Weaker bots that play like weaker people (relay/human.py): below Champion the bot's controls are shaped like a
   * player of its rank (later reactions, no high aerials, less clean touches, boost let go, slow recoveries) instead
   * of being held back by pauses and freezes. The rank is the one the bot's strength stands for; the shaping makes
   * a bot weaker by itself, so its strength is lifted a little (HUMAN_LIFT steps at Bronze, less higher up) and the
   * pauses of the ladder's lowest rungs stay off. Setting "humanBots" (on).
   *
   * The reaction of the rank is only filled up from the delay the bot plays with anyway (spec.human.own). Both on top
   * of each other made a cliff at Platinum: shaped against unshaped at the same strength 1:77 goals, without the second
   * reaction 17:19 (40 minutes of 3v3 each, RocketSim, 2026-12-25). A bot just below was no opponent at all, one just
   * above it, a bit of form away, played everybody off the pitch.
   *
   * Only up to Gold III (HUMAN_BELOW): the career's "Professional" bots stand for Platinum to Diamond on this scale,
   * and shaped there they stopped dribbling, hit late and lost their kickoffs (the owner: "they were dumb", every bot
   * of his matches shaped at rank 11 to 14). From Platinum up the bot plays as before.
   */
  const HUMAN_CHAMPION = 15;
  const HUMAN_BELOW = 9; // Platinum I
  function humanLift(r) {
    if (!current || !Number.isFinite(r) || ctx.settings.get("humanBots") === false || !current.relay) return r;
    const scale = scaleNow();
    const est = P.rankOf({ rating: r }, scale);
    if (!est || !est.rank || est.rank.i >= HUMAN_BELOW) return r;
    current.humanRank = est.rank.i;
    const weak = (HUMAN_CHAMPION - est.rank.i) / HUMAN_CHAMPION;
    const lift = Math.max(0, Math.min(10, Number(ctx.settings.get("humanLift")) || 5)) * weak;
    return Math.round(T.withSteps(r, lift, scale) * 1000) / 1000;
  }
  if (onBotScale) {
    ctx.hooks.around("engine:botRating", (next, ...args) => {
      const r = next(...args);
      if (!current || current.rated || !Number.isFinite(r)) return r;
      if (!current.rating && !current.steps && !current.form && current.fixed == null && current.cap == null) {
        current.rated = true;
        current.brainRating = r; // the strength BoostHub Brain plays at (it has its own human shaping, no lift)
        return humanLift(r);
      }
      current.rated = true; // once per bot
      // a preset that ignores the player's strength: its rank's rating, whatever the player, his form and the
      // difficulty make (and no form on top: the bot plays only by the preset)
      let out = current.fixed != null ? current.fixed : r + (current.rating || 0);
      if (current.fixed == null && (current.steps || current.form)) {
        // the strength settings and the form of the day along the ladders' own strength (the same at every level)
        const scale = scaleNow();
        if (current.steps) out = T.withSteps(out, current.steps, scale);
        if (current.form) out = T.withForm(out, current.form, scale);
      }
      if (current.cap != null) out = Math.min(out, current.cap);
      current.brainRating = Math.round(out * 1000) / 1000;
      return humanLift(Math.round(out * 1000) / 1000);
    });
  }

  /**
   * An original bot in ranked: ranked reads the match (goals, saves, quick chat) through the relay of the single
   * opponent marked for it. The relay then only watches: no rule, no chat, no hold, nothing thinned out.
   */
  function watchOnly(tomlPath, player, slot, cfg) {
    const p = plan(player, slot, cfg);
    if (!p || !p.timeline) return;
    const rules = { ...cfg.rules, noBump: false, yieldBall: false, boostDiscipline: false, passHelp: false, teamwork: false };
    chain(tomlPath, { ...cfg, rules, chatAmount: "off", chatOpponents: false, light: "off", waitBots: false }, { name: p.name, slot, timeline: p.timeline });
  }
  let originalSaid = null;

  if (ctx.hooks.has("main:botTomlFor")) {
    ensureWrapped() || log.warn("setup/player-bots.js was not found yet: tried again at the first match");
    ctx.hooks.around("main:botTomlFor", (next, player, points, difficulty, slot, ...rest) => {
      if (originalBots(difficulty)) {
        const toml = next(player, points, difficulty, slot, ...rest);
        try {
          const match = (ctx.game.state() || {}).pendingMatch;
          if (originalSaid !== match) log.info("original bots: this match's bots play as RL Career Hub makes them");
          originalSaid = match;
          watchOnly(toml, player, slot, config());
        } catch (e) {
          warnOnce("original bots", e);
        }
        return toml;
      }
      let p = null;
      let cfg = null;
      try {
        cfg = config();
        sayLight(cfg);
        p = plan(player, slot, cfg, difficulty);
        if (p) ensureWrapped();
      } catch (e) {
        warnOnce("plan", e);
        p = null;
      }
      if (!p) return next(player, points, difficulty, slot, ...rest);
      const system = brainSystem(difficulty);
      // one bot per player: the player's own bot all match, not a new one of its group at every kickoff
      // (the Brain's system too: the hub does not know it, and this bot is only the stand-in if the Brain cannot start)
      let diff = system && difficulty && typeof difficulty === "object" ? { ...difficulty, botSystem: "players" } : difficulty;
      // light bots too: the idle bots of a switching group would each sit in memory all match
      if ((cfg.oneBot || cfg.light !== "off" || p.bot !== "auto") && diff && typeof diff === "object" && diff.botSystem === "switching") diff = { ...diff, botSystem: "players" };
      // a bot chosen by a preset: the "classic" system plays only Nexto or Ripple, the player system any of them
      if (p.bot !== "auto" && diff && typeof diff === "object" && diff.botSystem === "classic") diff = { ...diff, botSystem: "players" };
      const outer = current;
      current = { ...p, slot, cfg, changes: [], hold: null, relay: wantsRelay(cfg, p) && !!pythonExe() && fs.existsSync(RELAY_SCRIPT) };
      const mine = current;
      let result;
      try {
        // without the bot-scale hook: onto the player's rating (the game halves it onto the bot scale)
        const extra = onBotScale ? 0 : p.rating + p.steps + p.form * T.FORM_POINTS * 2;
        result = next(player, onBotScale ? points : (Number(points) || 0) + extra, diff, slot, ...rest);
      } finally {
        current = outer;
      }
      if (mine.relay || mine.timeline) {
        try {
          mine.relayed = chain(result, cfg, mine);
        } catch (e) {
          // the toml stays as the game wrote it: the bot plays without us
          warnOnce("relay", e);
        }
      }
      try {
        record(mine, slot);
      } catch (e) {
        warnOnce("log", e);
      }
      // what botCarFor needs if BoostHub Brain plays this player instead (the plan, the strength)
      if (player && player.id != null) plans.set(String(player.id), mine);
      return result;
    });
  } else log.warn("main:botTomlFor not found: the bots stay as the game makes them");

  if (ctx.hooks.has("main:strengthForRating")) {
    ctx.hooks.around("main:strengthForRating", (next, ...args) => {
      const r = next(...args);
      if (!current) return r;
      if (current.nexto) {
        // Nexto plays, whatever strength was worked out for another bot before: his own delay counts, and no hold
        current.nexto = false; // the first call is the strength he plays, then come his better and worse form
        current.ownDelay = null;
        current.hold = null;
      }
      if (!(current.s > 0 || current.manual)) {
        noteDelay(r);
        return r;
      }
      try {
        if (current.manual) {
          // handicaps set by hand: Nexto's pauses go to our relay (it has no hesitating of its own)
          const { hold, ...out } = P.manualStrength(r, current.manual, "nexto");
          if (hold > 0 && current.relay && current.hold == null) current.hold = hold;
          noteDelay(out);
          noteChange("Nexto", r, out);
          return out;
        }
        const out = T.steadyNexto(r, current.s);
        noteDelay(out);
        noteChange("Nexto", r, out);
        return out;
      } catch (e) {
        warnOnce("nexto", e);
        return r;
      }
    });
  } else log.warn("main:strengthForRating not found: Nexto stays as the game makes it");

  // Ripple by rating (the "classic" bot system's Ultimate, and the stand-in when Ripple has no ladder): its sampling too
  if (ctx.hooks.has("main:rippleStrengthForRating")) {
    ctx.hooks.around("main:rippleStrengthForRating", (next, ...args) => {
      const r = next(...args);
      if (!current || !(current.s > 0 || current.manual) || !r) return r;
      if (r.stock && !current.manual) return r;
      try {
        const out = current.manual ? P.manualStrength(r, current.manual, "ripple") : T.steady(r, null, current.s);
        if (current.manual && out.hold > 0 && current.relay && current.hold == null) current.hold = out.hold;
        noteChange("Ripple", r, out);
        return out;
      } catch (e) {
        warnOnce("ripple", e);
        return r;
      }
    });
  }

  // ---------------------------------------------------------------- what the window shows

  ctx.actions.register("preview", (payload) => {
    const state = ctx.game.state();
    const cfg = config();
    if (!state || state.kickoff || !ctx.career.isPlayer(state)) return { show: false };
    if (originalBots(null)) return { show: false }; // chemistry does not move the original bots
    const user = ctx.career.player();
    const id = payload && payload.fixtureId;
    const fx = (state.fixtures || []).find((f) => f && f.id === id) || null;
    if (!user || !fx) return { show: false };
    const lineupOf = fromLeague("sideLineup");
    let ids = [];
    try {
      ids = lineupOf ? lineupOf(state, fx) || [] : [];
    } catch (e) {
      ids = [];
    }
    if (!ids.includes(user.id)) return { show: false };
    const mates = ids
      .filter((pid) => pid !== user.id)
      .map((pid) => playerById(state, pid))
      .filter(Boolean)
      .map((p) => {
        const chem = chemWith(user.id, p.id);
        const c = ctx.career.peekCondition(p);
        const eff = T.mateEffect({ chem, mind: c.mind, fatigue: c.fatigue }, cfg.chemAmount);
        return { id: p.id, name: p.name, chem, tier: T.chemTier(chem), rating: eff.rating, steady: eff.steady };
      });
    let rival = null;
    if (cfg.rival) {
      try {
        const side = fromLeague("userSideId");
        const team = fromLeague("teamById");
        const lineup = fromLeague("lineupFor");
        if (side && team && lineup) {
          const mine = side(state, fx);
          const opp = lineup(state, team(state, fx.homeId === mine ? fx.awayId : fx.homeId), fx) || [];
          const r = opp.find((pid) => rivalOf(user.id, pid));
          const p = r != null ? playerById(state, r) : null;
          if (p) rival = { id: p.id, name: p.name };
        }
      } catch (e) {
        rival = null;
      }
    }
    return { show: cfg.chem, chemOn: cfg.chem, steadyOn: cfg.steady, mates, rival };
  });

  // ---------------------------------------------------------------- the bot presets page

  const nameOf = (p) => (p && (typeof p.name === "string" ? p.name : p.name.en || p.name.de)) || "";

  /** the eleven bots as the game has them now (installed, own level, estimated rank, playstyle) */
  function botsNow() {
    const pb = playerBots();
    let data = null;
    try {
      data = pb && typeof pb.load === "function" ? pb.load() : null;
    } catch (e) {
      data = null;
    }
    const ladders = (data && data.ladders && data.ladders.bots) || null;
    const botReady = fromMain("botReady");
    const ready = (id) => {
      if (id === "nexto") return true; // part of the game itself
      const l = ladders && ladders[id];
      if (!l) return false;
      return typeof botReady === "function" ? !!botReady(l) : null;
    };
    const styles = data && data.assignments && data.assignments.playstyles;
    const names = (data && data.assignments && data.assignments.playstyleNames) || {};
    const scale = scaleNow();
    const list = P.catalogue({ ladders, ready, styles, scale }).map((b) => (b.style ? { ...b, style: { ...b.style, name: names[b.style.main] || b.style.main } } : b));
    return { list, best: P.bestVsSsl(list, scale), live: !!ladders };
  }

  /** everything the page draws: presets, assignment, bots, ranks, the saved draft */
  ctx.actions.register("presets.state", () => {
    const s = ctx.game.state();
    const scale = scaleNow();
    let own = [];
    try {
      own = store.list();
    } catch (e) {
      warnOnce("presets list", e);
    }
    const d = ctx.data.load();
    const kickoff = fromMain("KICK_OFF_READY");
    return {
      folder: store.dir,
      builtin: P.BUILTIN.map((b) => ({ id: b.id, preset: b.preset, builtin: true })),
      own,
      assign: assignment(),
      bots: botsNow(),
      ranks: P.RANKS.map((r) => ({ id: r.id, tier: r.tier, n: r.n, name: r.name, icon: r.icon, rating: P.ratingOfRank(r.id, scale) })),
      draft: d.draft && typeof d.draft === "object" ? { id: d.draft.id || null, preset: P.clean(d.draft.preset) } : null,
      test: testRun ? { label: testRun.label } : null,
      inCareer: !!(s && !s.kickoff),
      kickoff: kickoff !== false,
      difficulty: difficultyRanks(s),
      community: communityView(),
      communityOn: ctx.settings.get("communityBots") !== false,
      difficultyNow: s && s.difficulty ? String(s.difficulty) : null,
      brain: { mode: config().brain.mode, name: BR.NAME, system: (brainSystem(null) || { name: null }).name },
      original: originalBots(null),
    };
  });

  /** the window's work in progress, kept across menu visits and the quick test's match */
  ctx.actions.register("presets.draft", (p) => {
    const d = ctx.data.load();
    d.draft = p && p.preset ? { id: typeof p.id === "string" ? p.id : null, preset: P.clean(p.preset) } : null;
    ctx.data.save();
    return true;
  });

  ctx.actions.register("presets.save", (p) => {
    const preset = P.clean(p && p.preset);
    if (!nameOf(preset)) throw new Error("name");
    const id = store.save(preset, p && p.id);
    log.info(`preset saved: ${id} (${P.describe(preset, scaleNow())})`);
    return { id };
  });

  ctx.actions.register("presets.remove", (p) => {
    const id = p && p.id;
    if (!store.remove(id)) return { ok: false };
    for (const t of P.TARGETS) if (ctx.settings.get(P.SETTING_OF[t]) === id) ctx.settings.set(P.SETTING_OF[t], "");
    log.info(`preset deleted: ${id}`);
    return { ok: true };
  });

  ctx.actions.register("presets.assign", (p) => {
    const target = p && p.target;
    if (!P.TARGETS.includes(target)) throw new Error("target");
    const id = p && typeof p.id === "string" ? p.id : "";
    if (id && !store.get(id)) throw new Error("unknown preset");
    ctx.settings.set(P.SETTING_OF[target], id);
    log.info(`preset for ${target}: ${id || "none"}`);
    return { assign: assignment() };
  });

  ctx.actions.register("presets.openFolder", () => {
    if (!store.ensure()) throw new Error("no folder");
    require("electron").shell.openPath(store.dir);
    return true;
  });

  /** share: the preset as a short code on the clipboard (for Discord and the like) */
  ctx.actions.register("presets.copy", (p) => {
    const code = P.encode(P.clean(p && p.preset));
    require("electron").clipboard.writeText(code);
    return { length: code.length };
  });

  /** the code (or a preset file's JSON) on the clipboard becomes a preset in the folder */
  ctx.actions.register("presets.paste", () => {
    const preset = P.decode(require("electron").clipboard.readText());
    if (!preset) return { ok: false };
    if (!nameOf(preset)) preset.name = "Preset";
    if (typeof preset.name !== "string") preset.name = nameOf(preset);
    const id = store.save(preset);
    log.info(`preset pasted: ${id}`);
    return { ok: true, id, name: preset.name };
  });

  /** the quick test: this preset for the chosen side(s) of the next Kick Off match (the window starts it) */
  ctx.actions.register("presets.test", (p) => {
    const preset = P.clean(p && p.preset);
    const sides = p && ["mates", "opponents", "both"].includes(p.sides) ? p.sides : "opponents";
    const minutes = [1, 2, 3, 4, 5].includes(Number(p && p.minutes)) ? Number(p.minutes) : 2;
    testRun = {
      minutes: minutes < 5 ? minutes : 0,
      mates: sides !== "opponents" ? preset : null,
      opponents: sides !== "mates" ? preset : null,
      until: Date.now() + TEST_TTL,
      label: `${nameOf(preset) || "draft"} for ${sides}, ${minutes} min: ${P.describe(preset, scaleNow())}`,
    };
    log.info(`quick test armed: ${testRun.label}`);
    return { ok: true };
  });
  ctx.actions.register("presets.untest", () => {
    testRun = null;
    return true;
  });

  /** before the quick test closes a career: the game writes it first */
  ctx.actions.register("presets.saveCareer", () => ({ ok: ctx.game.save() }));

  // for debugging: what the last match's bots were changed to
  ctx.actions.register("last", () => last.slice(), { duringMatch: true });

  /**
   * Which rank the bots play like at each difficulty (an estimate, presets.js ranks): the league's players (the
   * career open now, else a typical spread of 60 to 92) put through the game's own bot strength for that
   * difficulty. For each: the weaker players (10 %), the middle and the best (90 %). The career setup and the bots
   * page show it, so a player knows what "Professional" means for him.
   */
  function difficultyRanks(state) {
    const botRating = ctx.game.get("league", "botRating");
    const list = ctx.game.get("league", "DIFFICULTIES");
    if (typeof botRating !== "function" || !Array.isArray(list)) return [];
    let ratings = state && Array.isArray(state.players) ? state.players.filter((p) => p && !p.retired && Number.isFinite(p.rating) && p.teamId != null).map((p) => p.rating) : [];
    if (ratings.length < 20) ratings = Array.from({ length: 33 }, (_, i) => 60 + i);
    ratings.sort((a, b) => a - b);
    const at = (q) => ratings[Math.min(ratings.length - 1, Math.max(0, Math.round(q * (ratings.length - 1))))];
    const scale = scaleNow();
    const outer = current;
    current = null; // the plain strength, without a bot of a match in the way
    try {
      return list.map((d) => {
        const rank = (r) => {
          const est = P.rankOf({ rating: botRating(r, d) }, scale);
          return est && est.rank ? { id: est.rank.id, i: est.rank.i, name: est.rank.name, icon: est.rank.icon } : null;
        };
        return { id: d.id, name: d.name, low: rank(at(0.1)), mid: rank(at(0.5)), high: rank(at(0.9)) };
      });
    } catch (e) {
      warnOnce("difficulty ranks", e);
      return [];
    } finally {
      current = outer;
    }
  }
  ctx.actions.register("difficultyRanks", () => ({ ok: true, list: difficultyRanks(ctx.game.state()) }));
  ctx.services.provide("bot-ranks", {
    difficultyRanks: (state) => difficultyRanks(state || ctx.game.state()),
    /** the career setup: weaker bots like people, on or off (a setting of every career) */
    setHumanBots: (on) => ctx.settings.set("humanBots", !!on),
    /** the career setup: Rocket League's own bots below a rank ("off", "gold", "platinum", "diamond") */
    setRlBots: (v) => (Object.keys(RL_BOTS_BELOW).includes(v) ? ctx.settings.set("rlBots", v) : false),
    humanBots: () => ctx.settings.get("humanBots") !== false,
  });

  log.info("ready");

  return {
    deactivate() {
      if (timer) clearTimeout(timer);
      flush();
      unwrap();
      removeSystems();
      current = null;
    },
  };
};
