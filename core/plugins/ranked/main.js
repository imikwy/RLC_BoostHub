"use strict";

const R = require("./rating");
/** the rank of a peak MMR for the views ({ tier, div }), null without one (slipz: "peak X MMR, GC1 Div 2") */
const peakRank = (mmr, mode) => (mmr == null || !Number.isFinite(Number(mmr)) ? null : ((r) => ({ tier: r.i, div: r.div }))(R.rankOf(mmr, mode)));
const W = require("./world");
const RP = require("./real");
const X = require("./texts");
const P = require("./posts");
const LV = require("./live");
const F = require("./forfeit");
const makeCoop = require("./coop");
const makeProfiles = require("./profiles");
const fs = require("fs");
const path = require("path");

/**
 * Ranked (main process): our own ranked mode with its own ladders, for every career.
 *
 *  - The ranked world (world.js): every pro of the career and a pool of unknown players have an MMR per mode;
 *    the world plays its own games every day (game:day-advanced), randoms rise and fall.
 *  - Ranked seasons like Rocket League's, on the career's in-game calendar (setting seasonCycle: 1-12 a year on
 *    fixed dates, every n days, with the career's season, or off): at a season end the final ranks go into the
 *    history, the season reward level (10 wins at a rank, like RL) becomes a reward, everyone gets a soft reset
 *    towards the middle and plays placements again. d.season: { n, start, career }.
 *  - Player careers: the user picks a start rank, queues 1v1, 2v2 or 3v3, gets mates and opponents from the world
 *    near his MMR and plays the match in Rocket League against bots of their strength, or simulates it (capped per
 *    day). The real match is a fixture of the game's own kind for 1v1/2v2/3v3 ("kickoff" fixtures carry a team
 *    size and the line-ups), so the game's own launcher, bots (bot-tuning included) and result reading do the work;
 *    while such a fixture exists a few hooks keep it out of the career (no stats, form, standings, posts) and give
 *    the unknown players a body (league:playerById). Everything goes away again once the result is in.
 *  - The ladder reaches into the whole career through ctx.career and the services: followers and fans from
 *    positions and milestones, news and Y posts, pros reacting when the user passes them, the coach's view of the
 *    ranked form and of too much grind (condition load: wellbeing turns lasting load into burnout), friendships and
 *    frustration with duo and trio mates, invites to 2s, rivalries from ranked duels (service "rivals"), orgs
 *    signing high-ranked free agents and unknown players (the game's makePlayer / completeTransfer), agency interest
 *    for the user, and the timeline (ctx.career.remember) for other features.
 *  - Manager careers: the world and the ladders run too; leaderboard free agents can be opened in the game's own
 *    player view (scouting, offers), unknown players can be invited to a trial and signed.
 */
/** the known pros ("p<id>") and creators ("c:<id>") among a match's opponents: [{ kind: "p"|"c", name }] */
function starsIn(opps) {
  return (Array.isArray(opps) ? opps : [])
    .filter((e) => e && e.name && /^(p\d|c:)/.test(String(e.key || "")))
    .map((e) => ({ kind: String(e.key).startsWith("c:") ? "c" : "p", name: String(e.name).slice(0, 40) }));
}

module.exports = function activate(ctx) {
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({
      world: null, // the packed ranked world (world.js pack)
      me: W.newUser(), // the user's ranked (player careers)
      pending: null, // the queued match: { id, mode, created, mates, opps, userMmr, fixtureId, started }
      lastDay: null,
      no1: {}, // mode -> key of the #1 (for the news when it changes)
      no1News: null, // the date of the last #1 news
      orgs: { last: null, season: null, count: 0, log: [] }, // signings by orgs
      trials: [], // manager career: unknown players invited to a trial { rid, until, tag }
      notes: [],
      noteSeq: 0,
      rivalQueue: [], // pros who will challenge the user to a 1v1 after ranked duels: { pid, date, duels: [w, l] }
      asked: {}, // pid -> ranked duels against the pro when he last wanted a showmatch
      yDay: null, // the day of the last Y reaction of a pro to the user
      postDay: null, // the day of the last post after a ranked game (posts.js)
      last: null, // the last result of a ranked game in Rocket League, until the window has shown it
      ffOpen: null, // the fixture whose forfeit profile went to our BakkesMod plugin and is not cleared yet
      holdOpen: null, // the fixture whose first kickoff our BakkesMod plugin holds for the user (not released yet)
      creatorSeen: {}, // creator id -> the day the user last met them in ranked (they do not come again right away)
      noFree: false, // the free agents were out of ranked at the last look at the #1 (the setting "freeAgents")
      season: null, // the ranked season: { n, start (date), career (the career's season at its start) }
    }),
  });

  // ------------------------------------------------------------------ game access

  const league = (name) => {
    try {
      const f = ctx.game.get("league", name);
      return typeof f === "function" ? f : null;
    } catch (e) {
      return null;
    }
  };
  const mainFn = (name) => {
    try {
      const f = ctx.game.get("main", name);
      return typeof f === "function" ? f : null;
    } catch (e) {
      return null;
    }
  };
  const setting = (key, state) => {
    try {
      return ctx.settings.get(key, state);
    } catch (e) {
      return undefined;
    }
  };
  /** the match-found countdown that starts Rocket League by itself (0 = off) */
  const autoStartSecs = (state) => {
    const v = Number(setting("autoStart", state));
    return Number.isFinite(v) ? Math.max(0, Math.min(60, Math.round(v))) : 10;
  };
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      ctx.log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const lang = () => {
    try {
      return ctx.game.language() === "de" ? "de" : "en";
    } catch (e) {
      return "en";
    }
  };
  /**
   * A text of ours in the game's language (ctx.t: other languages through the language packs, by the English).
   * Only for the hub and the career; what goes to our plugin in Rocket League stays German or English (lang()).
   */
  const tx = (o, vars) => (typeof ctx.t === "function" ? ctx.t(o, vars) : X.fill(o, lang(), vars));
  /** a filled text in German and English (for y-posts: textEn, textDe) plus the game's language when it is another */
  const both = (o, vars) => {
    const r = { en: X.fill(o, "en", vars), de: X.fill(o, "de", vars) };
    let code = "en";
    try {
      code = String(ctx.game.language() || "en");
    } catch (e) {
      code = "en";
    }
    if (code !== "de" && code !== "en") r[code] = tx(o, vars);
    return r;
  };

  const isCareer = (state) => !!state && Array.isArray(state.players) && Array.isArray(state.teams) && W.isDate(state.currentDate) && ctx.game.runsFor(state);
  const on = (state) => isCareer(state) && setting("enabled", state) !== false;
  const isPlayer = (state) => !!state && ctx.career.isPlayer(state);
  const effects = (state) => {
    const v = setting("effects", state);
    return v === "off" || v === "light" ? v : "normal";
  };
  const fxOn = (state) => effects(state) !== "off";
  /** the MMR of Champion I in a mode: from there a party leans more towards its best player (as in Rocket League) */
  const champOf = (mode) => R.mmrOfTier(R.CHAMP1, mode);
  /** the win streak bonus: "normal" (default), "light" or "off" (world.streakBonus) */
  const streakLevel = (state) => {
    const v = setting("streakBonus", state);
    return v === "off" || v === "light" ? v : "normal";
  };
  const placements = (state) => R.clamp(Math.round(Number(setting("placements", state)) || R.RULES.placements), 1, 10);
  /** wins at a rank for its season reward level: Rocket League's 10, or less (setting "rewardWins") */
  const rewardWins = (state) => R.clamp(Math.round(Number(setting("rewardWins", state)) || W.REWARD.wins), 1, W.REWARD.wins);
  const grindLimit = (state) => R.clamp(Math.round(Number(setting("grindLimit", state)) || 8), 2, 30);
  const asksPerDay = (state) => R.clamp(Math.round(Number(setting("partyAsks", state)) || W.PARTY.asksPerDay), 1, 30);
  const simCap = (state) => {
    const n = Number(setting("quickSims", state));
    return R.clamp(Math.round(Number.isFinite(n) ? n : 5), 0, 30); // 0 is a choice (no quick sims), not "unset"
  };
  /** the quick sims used today */
  const simsToday = (state, d) => (d.me.today && d.me.today.date === state.currentDate ? Number(d.me.today.sims) || 0 : 0);
  const worldSize = (state) => {
    const v = setting("worldSize", state);
    return W.SIZES[v] ? v : "normal";
  };

  const playerOf = (state, id) => (id == null ? null : (state.players || []).find((p) => p && p.id === id) || null);
  const teamOf = (state, id) => (id == null || id < 0 ? null : (state.teams || []).find((t) => t && t.id === id) || null);
  const userOf = (state) => (isPlayer(state) ? playerOf(state, state.userPlayerId) : null);
  const score = (a, b) => (typeof ctx.career.score === "function" ? Number(ctx.career.score(a, b)) || 0 : 0);
  const effRating = (p) => {
    const f = league("effRating");
    if (f) {
      try {
        return Number(f(p)) || Number(p.rating) || 60;
      } catch (e) {
        /* below */
      }
    }
    return R.clamp((Number(p.rating) || 60) + (Number(p.form) || 0), 40, 99);
  };
  const REGION_OF_NATION = X.REGION_OF_NATION;
  function regionOf(state, p) {
    if (!p) return "eu";
    const t = teamOf(state, p.teamId);
    if (t && t.region && W.REGIONS.includes(t.region)) return t.region;
    if (p.home && W.REGIONS.includes(p.home)) return p.home;
    const f = league("homeOf");
    if (f) {
      try {
        const r = f(state, p);
        if (r && W.REGIONS.includes(r)) return r;
      } catch (e) {
        /* below */
      }
    }
    return REGION_OF_NATION[p.nation] || "eu";
  }
  /** a player's BoostHub crew badge (the crew plugin), or null */
  const crewOf = (id) => {
    try {
      const svc = ctx.services.get("crew");
      return svc && typeof svc.of === "function" && id != null ? svc.of(id) : null;
    } catch (e) {
      return null;
    }
  };
  /** the name an entry carries in Rocket League (a crew member's with his role: "ikwy | Developer") */
  const gameNameOf = (e) => {
    if (!e || e.kind !== "p") return e ? e.name : "";
    try {
      const svc = ctx.services.get("crew");
      return svc && typeof svc.gameName === "function" ? svc.gameName(e.id, e.name) : e.name;
    } catch (err) {
      return e.name;
    }
  };
  const isPro = (state, p) => !!p && !p.retired && !p.isUser && p.id !== state.userPlayerId;
  /** a co-op friend's player (coop plugin): a human, never moved by ranked's AI (coop.js) */
  const isCoop = (p) => !!(p && p.rlcCoop);
  /** the setting "Free agents in ranked" is off: nobody without a club on the leaderboards or in the search */
  const noFree = (state) => setting("freeAgents", state) === false;
  /** a player ranked leaves out because of it: no club (Road to Pro's club of the clubless is none); a co-op friend never */
  function isOut(state, p) {
    if (!p || !noFree(state) || isCoop(p)) return false;
    const t = teamOf(state, p.teamId);
    return !t || !!t.rlcFreeAgent;
  }
  let coopApi = null;
  const CO = () =>
    coopApi ||
    (coopApi = makeCoop({ ctx, R, W, X, safe, playerOf, userOf, data, world, partyIds, mateOf, startParty, dropMate, isPro }));

  // ------------------------------------------------------------------ our data and the world

  function data(state) {
    const d = store.get(state);
    if (!d.me || typeof d.me !== "object") d.me = W.newUser();
    const fresh = W.newUser();
    for (const k of Object.keys(fresh)) if (d.me[k] == null || typeof d.me[k] !== typeof fresh[k] || Array.isArray(fresh[k]) !== Array.isArray(d.me[k])) d.me[k] = fresh[k];
    for (const k of ["no1", "orgs", "asked"]) if (!d[k] || typeof d[k] !== "object") d[k] = k === "orgs" ? { last: null, season: null, count: 0, log: [] } : {};
    for (const k of ["notes", "trials", "rivalQueue"]) if (!Array.isArray(d[k])) d[k] = [];
    if (!Array.isArray(d.orgs.log)) d.orgs.log = [];
    if (!Array.isArray(d.me.asked.who)) d.me.asked.who = [];
    // a party of one mate as it was first saved ({ pid, ... }) becomes the party with a list of mates
    if (d.me.party && !Array.isArray(d.me.party.mates)) {
      const o = d.me.party;
      d.me.party = Number.isFinite(Number(o.pid)) ? { since: o.since, mode: o.mode, g: o.g || 0, w: o.w || 0, l: o.l || 0, mates: [{ pid: Number(o.pid), joined: o.since, g: o.g || 0, w: o.w || 0, l: o.l || 0, run: o.run || 0, chem0: o.chem0 || 0, club: !!o.club, how: o.how || "invite" }] } : null;
    }
    if (d.me.party && !d.me.party.mates.length) d.me.party = null;
    return d;
  }

  const worlds = new WeakMap(); // store data -> the unpacked world
  function prosOf(state) {
    return state.players.filter((p) => isPro(state, p)).map((p) => ({ id: p.id, rating: Number(p.rating) || 60, name: p.name }));
  }
  /** the world of this career (seeded the first time) */
  function world(state, d) {
    let w = worlds.get(d);
    if (w) {
      syncTop(state, d, w);
      syncOnly(state, w);
      return w;
    }
    if (d.world) w = W.unpack(d.world);
    if (!w || !w.seed) {
      const seed = `${state.userPlayerId == null ? "m" : state.userPlayerId}:${state.startDate || state.currentDate}:${(state.players || []).length}`;
      w = W.seedWorld({ seed, size: worldSize(state), today: state.currentDate, season: d.season && d.season.n ? d.season.n : 1, pros: prosOf(state), top: worldTop(state), solo: W.soloFromCareer(state) });
      d.world = W.pack(w);
      ctx.log.info(`ranked world seeded: ${Object.keys(w.pros).length} pros, ${w.rnd.length} unknown players`);
    }
    worlds.set(d, w);
    const renamed = W.cleanTags(w);
    if (renamed) {
      d.world = W.pack(w);
      ctx.log.info(`ranked: ${renamed} unknown player(s) with a name nobody should have got another one`);
    }
    syncTop(state, d, w);
    syncReal(state, d, w);
    syncOnly(state, w);
    return w;
  }
  /**
   * Who is in ranked (world.js ladder): everyone, or without free agents the players with a club and the co-op friends.
   * Only for the moment, never in the save: looked up anew each time, so a signing or a release counts at once.
   */
  function syncOnly(state, w) {
    if (!noFree(state)) {
      w.only = null;
      return;
    }
    const clubs = new Set(state.teams.filter((t) => t && !t.rlcFreeAgent).map((t) => t.id));
    w.only = new Set(state.players.filter((p) => p && (isCoop(p) || (p.teamId >= 0 && clubs.has(p.teamId)))).map((p) => p.id));
  }
  /**
   * The career's pros in the world: new ones seeded, gone ones out, every pro ranked in all three modes (an older
   * world's pro without a mode gets one; nobody's MMR moves), and the 1v1 strength from the career's real data.
   */
  function syncWorldPros(state, w) {
    const solo = W.setSolo(w, W.soloFromCareer(state));
    const r = W.syncPros(w, prosOf(state));
    if (r.filled) ctx.log.info(`ranked: ${r.filled} missing mode(s) of pros seeded (every pro plays 1v1, 2v2 and 3v3)`);
    if (solo) ctx.log.info(`ranked: the 1v1 strength of ${solo} pro(s) follows the career's 1v1 record`);
    return r;
  }
  /**
   * The real players of the user's pasted lists (d.real: { 1|2|3: [{ name, mmr }], seq, at }) in the world, while
   * the setting is on. A new list or the setting changing puts them in again (or takes them out).
   */
  function syncReal(state, d, w) {
    const lists = d.real && typeof d.real === "object" ? d.real : null;
    const any = !!lists && R.MODES.some((m) => Array.isArray(lists[m]) && lists[m].length);
    const sig = setting("realPlayers", state) !== false && any ? `${lists.seq || 0}:${w.top}` : "";
    if ((w.realSig || "") === sig) return false;
    if (sig) {
      const r = W.applyReal(w, lists, prosOf(state));
      ctx.log.info(`ranked: real players from the user's lists: ${r.players} unknown players renamed, ${r.pros} pros placed`);
    } else W.clearReal(w);
    w.realSig = sig;
    commit(d, w);
    return true;
  }
  /** paste a leaderboard for a mode ({ mode, text }); an empty text takes the mode's list out */
  function realList(state, q) {
    const d = data(state);
    const mode = R.MODES.includes(Number(q && q.mode)) ? Number(q.mode) : 2;
    const text = String((q && q.text) || "").slice(0, 200000);
    const list = text.trim() ? RP.parseBoard(text, { min: mode === 1 ? 600 : 900 }) : [];
    if (text.trim() && !list.length) return X.ERR("realEmpty");
    d.real = d.real && typeof d.real === "object" ? d.real : { seq: 0 };
    if (list.length) d.real[mode] = list;
    else delete d.real[mode];
    d.real.seq = (Number(d.real.seq) || 0) + 1;
    d.real.at = state.currentDate;
    const w = world(state, d);
    const names = new Set(prosOf(state).map((p) => RP.nameKey(p.name)));
    return { ok: true, mode, count: list.length, pros: list.filter((e) => names.has(RP.nameKey(e.name))).length, on: setting("realPlayers", state) !== false, top: w.top };
  }
  /** the setting "Top of the world": "real" (like Rocket League) or "compact" (as before) */
  const worldTop = (state) => (setting("worldTop", state) === "compact" ? "compact" : "real");
  /** the world's top follows the setting: every MMR of 2v2 and 3v3 moves to the same rank on the new scale */
  function syncTop(state, d, w) {
    const want = worldTop(state);
    if (w.top === want) return false;
    const was = w.top;
    const move = W.setTop(w, want);
    if (!move) return false;
    for (const [mode, m] of Object.entries((d.me && d.me.modes) || {})) {
      if (!m) continue;
      for (const k of ["mmr", "peak", "seasonPeak"]) if (m[k] != null) m[k] = move(Number(mode), m[k]);
    }
    if (d.me && d.me.start) for (const mode of Object.keys(d.me.start)) if (d.me.start[mode] != null) d.me.start[mode] = move(Number(mode), d.me.start[mode]);
    if (d.pending && !d.pending.started) {
      const p = d.pending;
      p.userMmr = move(p.mode, p.userMmr);
      for (const e of [...(p.mates || []), ...(p.opps || [])]) if (e && e.mmr != null) e.mmr = move(p.mode, e.mmr);
    }
    commit(d, w);
    ctx.log.info(`ranked: the top of the world is now "${want}" (was "${was}"): everybody moved to the same rank on the new scale`);
    return true;
  }
  /** the MMR model: "real" (Elo and a real queue) or "air" (the rule by world position) */
  const mmrModel = (state) => (setting("mmrModel", state) === "air" ? "air" : "real");
  /** MMR of an even game for a settled player (the setting; Rocket League: about 9) */
  const kMul = (state) => {
    const v = Number(setting("mmrPerGame", state));
    return Number.isFinite(v) && v >= 3 && v <= 30 ? v / 9 : 1;
  };
  /** what the position does to a game: the "air" rule only in that model; K for both */
  function airFor(state, pos) {
    const k = kMul(state);
    const a = mmrModel(state) === "air" && pos ? R.topAir(pos) : { gain: 1, loss: 1, form: 0 };
    return { gain: Math.round(a.gain * k * 100) / 100, loss: Math.round(a.loss * k * 100) / 100, form: a.form, rule: a.gain < 1 };
  }
  /** in the real queue this share of the ladder is searching at once (fewer at night) */
  function searchingShare(state) {
    if (mmrModel(state) !== "real") return 0;
    const h = new Date().getHours();
    return h >= 2 && h <= 6 ? 0.18 : 0.3;
  }
  const commit = (d, w) => {
    d.world = W.pack(w);
  };

  /** the randoms' count follows the setting */
  function resize(state, d, w) {
    const want = W.SIZES[worldSize(state)];
    if (w.size === worldSize(state) && Math.abs(w.rnd.length - want) < 5) return false;
    w.size = worldSize(state);
    const taken = new Set(w.rnd.map((r) => String(r[1]).toLowerCase()));
    const rand = W.rng(`${w.seed}:resize:${state.currentDate}:${want}`);
    while (w.rnd.length < want) w.rnd.push(W.makeRandom(w, state.currentDate, rand, taken, false));
    if (w.rnd.length > want) {
      // the ones lowest on the 2s ladder go first
      const val = (r) => Math.max(r[W.RND_HEAD], r[W.RND_HEAD + W.MODE_W], r[W.RND_HEAD + 2 * W.MODE_W]);
      w.rnd.sort((a, b) => val(b) - val(a));
      w.rnd.length = want;
    }
    return true;
  }

  function proInfoFn(state) {
    const map = new Map();
    // a co-op friend plays their own games (with the user), never ones the world makes up
    for (const p of state.players) if (isPro(state, p) && !isCoop(p)) map.set(p.id, p);
    const memo = new Map();
    return (pid) => {
      if (memo.has(pid)) return memo.get(pid);
      const p = map.get(pid);
      const out = p ? { rating: Number(p.rating) || 60, form: Number(p.form) || 0, cond: ctx.career.peekCondition(p) } : null;
      memo.set(pid, out);
      return out;
    };
  }

  // ------------------------------------------------------------------ the user

  const me = (d) => d.me;
  /** the user's skill in the quick sim (his head and legs are in his match form) */
  function userSkill(state, u, mode) {
    const c = ctx.career.peekCondition(u);
    const w = world(state, data(state));
    return W.toWorld(w, mode, R.skillOfRating(effRating(u), mode) + ((Number(c.fitness) || 85) - 85) * 0.3);
  }
  /** the start MMR "by your skill": a little below the user's level, the placements find the rest */
  function suggestedStart(state, mode) {
    const u = userOf(state);
    if (!u) return R.mmrOfTier(R.CHAMP1, mode);
    return Math.round(W.toWorld(world(state, data(state)), mode, R.skillOfRating(Number(u.rating) || 60, mode)) - 60);
  }

  function userLadderEntry(state, d, mode) {
    return W.userEntry(d.me, mode, placements(state));
  }

  /** sorted MMRs of a ladder (optionally one region), the user left out */
  function sortedMmrs(state, w, mode, region) {
    const regionOfKey = region ? regionMap(state, w) : null;
    return W.ladder(w, mode)
      .filter((e) => !region || regionOfKey(e) === region)
      .map((e) => e.mmr);
  }
  function regionMap(state, w) {
    const cache = new Map();
    return (e) => {
      if (e.kind === "r") return e.region || "eu";
      if (e.kind === "u") return regionOf(state, userOf(state));
      if (!cache.has(e.id)) cache.set(e.id, regionOf(state, playerOf(state, e.id)));
      return cache.get(e.id);
    };
  }
  /** the user's position in a mode (global or in a region), null when not placed */
  function userPosition(state, d, w, mode, region) {
    const e = userLadderEntry(state, d, mode);
    if (!e) return null;
    return R.position(e.mmr, sortedMmrs(state, w, mode, region), mode, { dense: W.denseOf(w), top: w.top, share: region ? W.REGION_SHARE[region] || 0.1 : 1 });
  }

  // ------------------------------------------------------------------ notes for the window

  function note(state, d, kind, extra) {
    const n = { id: ++d.noteSeq, kind, date: state.currentDate, ...(extra || {}) };
    d.notes.push(n);
    if (d.notes.length > 12) d.notes.splice(0, d.notes.length - 12);
    if (setting("notify", state) !== false) ctx.ui.push("note", n);
    return n;
  }

  // ------------------------------------------------------------------ posts, news, followers

  const MEDIA = { name: "RL Ranked Watch", handle: "rlrankedwatch", followers: 96000 };
  function mediaPost(state, text, targetId) {
    return safe(
      "media post",
      () => ctx.career.post({ kind: "fan", authorId: -1, viewer: true, name: MEDIA.name, handle: MEDIA.handle, club: "", followers: MEDIA.followers, verified: true, text, ...(targetId != null ? { targetId, mention: true, seen: false, tone: "respect" } : {}) }, state),
      false
    );
  }
  /** a pro posts on Y (through y-social when it runs, else a plain post of ours) */
  /** extra: more vars for y-posts (userWon: how the game went for the user, so its reply options fit) */
  function proPost(state, p, texts, aboutUser, extra) {
    const u = userOf(state);
    const svc = ctx.services.get("y-posts");
    if (svc && typeof svc.post === "function") {
      try {
        const id = svc.post({ author: p.id, kind: "ranked", vars: { ...(extra || {}), textEn: texts.en, textDe: texts.de, to: aboutUser && u ? u.id : undefined }, mention: !!aboutUser });
        if (id != null && id !== false) return id;
      } catch (e) {
        ctx.log.warn("y-posts: " + (e && e.message));
      }
    }
    const t = teamOf(state, p.teamId);
    const handle = league("handleFor");
    return safe(
      "pro post",
      () =>
        ctx.career.post(
          {
            kind: "player",
            authorId: p.id,
            name: p.name,
            handle: handle ? handle(p.name) : String(p.name).toLowerCase().replace(/[^a-z0-9]/g, ""),
            club: t ? t.name : "Free agent",
            followers: p.followers || 0,
            verified: (p.followers || 0) >= 50000,
            text: tx(texts),
            ...(aboutUser && u ? { targetId: u.id, mention: true, seen: false, tone: "respect" } : {}),
          },
          state
        ),
      false
    );
  }
  function followers(state, p, reach, key) {
    const bump = league("bumpFollowers");
    if (!bump || !p || !(reach > 0)) return 0;
    return safe("followers", () => Number(bump(state, p, reach, ctx.career.rand(`ranked:fol:${key}:${state.currentDate}`))) || 0, 0);
  }

  // ------------------------------------------------------------------ the day

  let busy = false;
  function logSession(d,date,id,mode,won,delta,before) {
    if(d.sessionDate!==date){d.sessionDate=date; d.sessions={};}
    const modes=(d.sessions[id] ||= {});
    const row=(modes[mode] ||= {date,kind:"Ranked "+mode+"v"+mode,before,w:0,l:0,delta:0});
    row[won?"w":"l"]++;
    row.delta+=delta;
    row.wl=row.w+"W-"+row.l+"L";
    row.after=before+delta; // row.before is where the session began, not this match
    row.unit="MMR";
    row.note="MMR "+Math.round(row.before)+" → "+Math.round(row.after);
  }
  /**
   * The day's end pulls everybody who played a few points towards his skill (world.js anchor). The session closes on the
   * rating he really has then: before + delta (his games) + adjust (that pull) = after = the number on his profile.
   */
  function closeSessions(d,w) {
    for(const [id,modes] of Object.entries(d.sessions||{})) for(const [mode,row] of Object.entries(modes)) {
      const now=W.statsOf(w,"p"+id,Number(mode))?.mmr;
      if(!Number.isFinite(now)) continue;
      row.adjust=now-row.before-row.delta;
      row.after=now;
      row.note="MMR "+Math.round(row.before)+" → "+Math.round(row.after);
      Object.assign(row,d.evenings?.[id]); // what the evening was for, and why it ended
    }
    delete d.evenings;
  }

  function daily(state) {
    if (busy || !on(state)) return;
    busy = true;
    try {
      const d = data(state);
      const w = world(state, d);
      purge(state, d);
      const today = state.currentDate;
      if (d.lastDay === today) return;
      d.lastDay = today;
      if (d.pending && !d.pending.started && d.pending.created !== today) d.pending = null; // a queue from yesterday is gone
      resize(state, d, w);
      syncWorldPros(state, w);
      // the season first: at its end the ladders get their soft reset
      if (seasonDue(state, seasonOf(state, d, w))) seasonChange(state, d, w);
      // the days since the last look (capped: a long jump plays the last two weeks)
      const behind = w.day && W.isDate(w.day) ? W.daysBetween(w.day, today) : 1;
      const days = R.clamp(behind, 0, 14);
      const info = proInfoFn(state);
      const schedule=ctx.services.has("road-to-pro")?ctx.services.get("road-to-pro")?.reserved?.(state):null;
      for (let k = days - 1; k >= 0; k--) W.simulateDay(w, { today: W.addDays(today, -k), proInfo: info,
        sessions:!!schedule,blocked:schedule?new Set(schedule):null,
        wants:schedule?ctx.services.get("road-to-pro")?.wants?.(state):null,
        onEvening:k===0 && schedule?(id,x)=>{ (d.evenings ||= {})[id]=x; }:null,
        onGame:k===0 && schedule?(...args)=>logSession(d,today,...args):null });
      if (behind > days) w.day = today;
      if (schedule && days > 0 && d.sessionDate === today) closeSessions(d, w);
      commit(d, w);
      if (isPlayer(state)) userDay(state, d, w);
      if (isPlayer(state)) safe("scrims day", () => scrimsDay(state, d));
      worldFame(state, d, w);
      orgsDay(state, d, w);
      newsOfNo1(state, d, w);
      commit(d, w);
    } catch (e) {
      ctx.log.error("ranked day failed:", e);
    } finally {
      busy = false;
    }
  }

  // ------------------------------------------------------------------ ranked seasons

  /** the season cycle of the settings (world.js seasonCycle) */
  const cycleOf = (state) => W.seasonCycle(setting("seasonCycle", state), setting("seasonDays", state));
  /**
   * The ranked season: { n, start, career }. Saves from before ranked had seasons of their own ran with the career's
   * season (the world's season was the career's): that number goes on, the new calendar counts from today.
   */
  function seasonOf(state, d, w) {
    let s = d.season;
    if (!s || typeof s !== "object" || !(Number(s.n) >= 1) || !W.isDate(s.start)) {
      const old = Number(w.season);
      s = d.season = { n: Number.isFinite(old) && old >= 1 ? Math.round(old) : 1, start: state.currentDate, career: state.season == null ? null : state.season };
    }
    w.season = s.n;
    // while the cycle does not follow the career's season, its number only marks where it stands
    if (cycleOf(state) !== "career") s.career = state.season == null ? null : state.season;
    return s;
  }
  /** the day the current season ends (the next one starts that day), or null */
  const seasonEnd = (state, s) => W.seasonEndAfter(s.start, cycleOf(state));
  function seasonDue(state, s) {
    const c = cycleOf(state);
    if (c === "off") return false;
    if (c === "career") return state.season != null && s.career != null && state.season !== s.career;
    const end = seasonEnd(state, s);
    return !!end && state.currentDate >= end;
  }
  const titlesSvc = () => (ctx.services.has("titles") ? safe("titles service", () => ctx.services.get("titles"), null) : null);
  /** a season's titles for one player: how many are new. The titles plugin stores the result, not every title */
  function giveSeason(ts, state, pid, season, level, positions) {
    if (typeof ts.awardSeason === "function") return ts.awardSeason(state, pid, season, level, positions);
    return ts.seasonTitles(season, level, positions).filter((t) => ts.award(state, pid, t)).length; // an older titles plugin
  }
  /**
   * the pros' season titles: their best final rank (Champion and up) and a top 100, top 10 or #1 place per mode.
   * `userAt`: the user's final place per mode ({ [mode]: place | null }): the ladder here is everyone but the user,
   * so a pro at or below the user's place is one further down (else the best pro was "#1" next to a #1 user)
   */
  function proSeasonTitles(state, w, season, userAt) {
    const ts = titlesSvc();
    if (!ts) return;
    const byPid = new Map();
    for (const mode of R.MODES) {
      const list = W.ladder(w, mode).sort((a, b) => b.mmr - a.mmr);
      const up = userAt && Number(userAt[mode]) >= 1 ? Number(userAt[mode]) : null;
      list.forEach((e, i) => {
        if (e.kind !== "p" || !(Number(e.games) > 0)) return;
        const x = byPid.get(e.id) || { level: -1, positions: {} };
        const t = R.rankOf(e.mmr, mode).t;
        const level = t === "ssl" ? 7 : t === "gc" ? 6 : t === "champion" ? 5 : -1;
        x.level = Math.max(x.level, level);
        const place = module.exports.placeWithUser(i, up);
        if (place <= 100) x.positions[mode] = place;
        byPid.set(e.id, x);
      });
    }
    let n = 0;
    for (const [pid, x] of byPid) {
      const p = playerOf(state, pid);
      if (!isPro(state, p)) continue;
      n += giveSeason(ts, state, pid, season, x.level, x.positions);
    }
    if (n) ctx.log.info(`ranked season ${season}: ${n} title(s) for pros`);
  }

  /** the season for the window: number, dates, the cycle and the user's season reward level */
  function seasonView(state, d, w) {
    const s = seasonOf(state, d, w);
    const end = seasonEnd(state, s);
    const c = cycleOf(state);
    const r = W.rewardOf(d.me, rewardWins(state));
    return {
      n: s.n,
      start: s.start,
      end,
      left: end ? Math.max(0, W.daysBetween(state.currentDate, end)) : null,
      cycle: typeof c === "object" ? "days" : c,
      reward: { level: r.level, wins: r.wins, of: rewardWins(state), tier: r.level >= 0 ? W.rewardTier(r.level) : null, next: r.level < W.REWARD.groups.length - 1 ? W.rewardTier(r.level + 1) : null },
      // the titles this season gives (titles plugin), what is reached already marked: the reward level and the
      // places as they stand now
      titles: safe(
        "title preview",
        () => {
          const ts = titlesSvc();
          if (!ts || typeof ts.seasonPreview !== "function") return [];
          const pos = {};
          if (isPlayer(state)) for (const mode of R.MODES) pos[mode] = R.placement((d.me.modes[mode] || {}).placed, placements(state)).done ? userPosition(state, d, w, mode, null) : null;
          return ts.seasonPreview(s.n, r.level, pos);
        },
        []
      ),
      // the reward card (titles plugin): every reward of the season with its title and tracker colour
      rewards: safe(
        "reward card",
        () => {
          const ts = titlesSvc();
          if (!ts || typeof ts.seasonRewards !== "function") return null;
          const pos = {};
          if (isPlayer(state)) for (const mode of R.MODES) pos[mode] = R.placement((d.me.modes[mode] || {}).placed, placements(state)).done ? userPosition(state, d, w, mode, null) : null;
          return ts.seasonRewards(s.n, r.level, pos);
        },
        null
      ),
    };
  }

  /** the season ends (its end date, the career's season, or the settings button "start a new season now") */
  function seasonChange(state, d, w) {
    const cur = seasonOf(state, d, w);
    const old = cur.n;
    const next = old + 1;
    const positions = {};
    const extra = {};
    if (isPlayer(state)) {
      for (const mode of R.MODES) {
        positions[mode] = userPosition(state, d, w, mode, null);
        extra[mode] = userLadderEntry(state, d, mode);
      }
    }
    const reset = setting("seasonReset", state) !== "none";
    // the season's titles for the pros (and co-op friends): from their final ranks and places (the user's counted),
    // before the reset
    safe("season titles", () => proSeasonTitles(state, w, old, isPlayer(state) ? positions : null));
    W.seasonReset(w, next, extra, { reset });
    d.season = { n: next, start: state.currentDate, career: state.season == null ? null : state.season };
    if (!isPlayer(state)) {
      ctx.log.info(`ranked season ${old} over, ${reset ? "soft reset" : "no reset"} for season ${next}`);
      return;
    }
    const entry = W.userSeasonEnd(d.me, old, positions, placements(state), w.top, reset);
    // the user's titles: the season reward level reached and the final places (titles plugin)
    safe("season titles", () => {
      const ts = titlesSvc();
      const u = userOf(state);
      if (!ts || !u) return;
      giveSeason(ts, state, u.id, old, entry.level, positions);
    });
    const lines = Object.entries(entry.m).map(([mode, v]) => `${R.MODE_KEYS[mode]}: ${v[2] >= 0 ? R.rankName(R.TIERS[v[2]], lang()) : tx(X.T.unplaced)}${v[3] ? ` (#${v[3].toLocaleString("en-US")})` : ""}`);
    if (lines.length) {
      const level = entry.level >= 0 ? tx(X.T.rewardLevelLine, { rank: R.rankName({ t: W.REWARD.groups[entry.level], n: 0 }, lang()) }) : tx(X.T.rewardLevelNone);
      ctx.career.mail({ title: tx(X.T.seasonMailTitle, { s: old }), body: tx(reset ? X.T.seasonMailBody : X.T.seasonMailBodyKeep, { s: old, next, lines: lines.join("\n"), level, n: entry.rewards.length }) }, state);
      const u = userOf(state);
      ctx.career.remember({ type: "ranked:season", text: `${u ? u.name : "?"}: ranked season ${old} over`, players: u ? [u.id] : [], data: { season: old, modes: entry.m, rewards: entry.rewards } });
      note(state, d, "season", { s: old, next, rewards: entry.rewards.length, level: entry.level });
    }
    ctx.log.info(`ranked season ${old} over, ${reset ? "soft reset" : "no reset"} for season ${next}`);
  }

  /**
   * A pro asks the user to queue (why: "friend" | "again"): an invite on the ranked screen, and he asks on Y, with
   * a mention (y-social writes it in his voice; without y-social a plain post). Taking it starts a party.
   */
  function askUser(state, d, p, mode, why) {
    const u = userOf(state);
    if (!u || !p) return null;
    const today = state.currentDate;
    d.me.invites.unshift({ pid: p.id, until: W.addDays(today, 2), mode, why, at: today });
    note(state, d, "invite", { pid: p.id, name: p.name, mode, why });
    const list = why === "again" ? X.T.askAgain : X.T.askFriend;
    const rand = ctx.career.rand(`ranked:ask:${p.id}:${today}`);
    const t = list[Math.floor(rand() * list.length) % list.length];
    const vars = { target: `@${handleOf(u.name)}`, mode: R.MODE_KEYS[mode] || "2v2" };
    safe("ask post", () => proPost(state, p, both(t, vars), true, { family: "ranked", invite: true }));
    ctx.log.info(`ranked: ${p.name} asks the user to queue ${R.MODE_KEYS[mode]} (${why})`);
    return d.me.invites[0];
  }

  /** the user's day: fame from the ladder, invites, the coach's week, rivals from ranked duels */
  function userDay(state, d, w) {
    const u = userOf(state);
    if (!u) return;
    const m = d.me;
    const today = state.currentDate;
    // yesterday's games end; the week for the coach
    if (m.today.date !== today) {
      if (m.today.date && m.today.games > grindLimit(state)) m.week.overDays = (m.week.overDays || 0) + 1;
      m.today = { date: today, games: 0, sims: 0, real: 0, coachSaw: false };
    }
    // yesterday's party is over (a party is a session of one day)
    if (m.party && m.party.since !== today) safe("party end", () => endParty(state, d, "day"));
    if (!m.week.start) m.week.start = today;
    if (W.daysBetween(m.week.start, today) >= 7) {
      const c = W.coachWeek({ games: m.week.games, overDays: m.week.overDays, rate: m.week.games ? m.week.wins / m.week.games : 0, strength: effects(state), clubGames: m.week.club });
      if (c.d && u.teamId != null && u.teamId >= 0) {
        ctx.career.relate(`coach:${u.teamId}`, u.id, c.d, c.why);
        const kind = /too much/.test(c.why) ? "weekGrind" : /good form/.test(c.why) ? "weekGood" : /poor form/.test(c.why) ? "weekPoor" : "weekTeam";
        coachMail(state, d, kind, { games: m.week.games, wins: m.week.wins || 0, club: m.week.club || 0 });
      }
      m.week = { start: today, games: 0, wins: 0, overDays: 0, club: 0 };
    }
    if (!fxOn(state)) return;
    // the best position of the day: a little fame every day
    let best = 0;
    let bestMode = null;
    for (const mode of R.MODES) {
      const pos = userPosition(state, d, w, mode, null);
      const tier = W.fameTier(pos);
      if (tier > best) {
        best = tier;
        bestMode = mode;
      }
    }
    if (best) {
      const f = W.dailyFame(best, effects(state));
      followers(state, u, f.reach, `day:${bestMode}`);
      if (f.fans) ctx.career.relate("fans", u.id, f.fans, `ranked: top of the ${R.MODE_KEYS[bestMode]} ladder`);
    }
    // friends ask for 2s: ranked friends, team-mates of the club and pros who follow the user on Y (they need less)
    m.invites = m.invites.filter((x) => x && x.until >= today);
    // a mate of a good evening asks again the next day (on Y)
    const again = m.again;
    if (again && W.daysBetween(again.date, today) >= 1) {
      m.again = null;
      const p = playerOf(state, again.pid);
      const rand = ctx.career.rand(`ranked:again:${today}:${again.pid}`);
      if (!m.party && setting("parties", state) !== false && W.daysBetween(again.date, today) <= 2 && isPro(state, p) && !isCoop(p) && !isOut(state, p) && w.pros[p.id] && rand() < 0.45 && !m.invites.some((x) => x.pid === p.id))
        askUser(state, d, p, again.mode === 3 ? 3 : 2, "again");
    }
    if (!m.invites.length && !m.party && setting("parties", state) !== false) {
      const rand = ctx.career.rand(`ranked:invite:${today}:${u.id}`);
      if (rand() < 0.08) {
        const mine = m.modes[2] && m.modes[2].mmr != null ? m.modes[2].mmr : suggestedStart(state, 2);
        const fans = followerIds(state);
        const friends = ctx.career
          .relations({ to: u.id })
          .filter((r) => /^\d+$/.test(r.from))
          .map((r) => ({ r, p: playerOf(state, Number(r.from)) }))
          .filter(({ r, p }) => p && r.score >= (u.teamId >= 0 && p.teamId === u.teamId ? 10 : fans.has(p.id) ? 15 : 30))
          .map(({ p }) => p)
          .filter((p) => isPro(state, p) && w.pros[p.id] && !isCoop(p) && !isOut(state, p))
          .filter((p) => {
            const s = W.statsOf(w, "p" + p.id, 2);
            return s && Math.abs(s.mmr - mine) <= 350;
          });
        if (friends.length) {
          const p = friends[Math.floor(rand() * friends.length) % friends.length];
          askUser(state, d, p, 2, "friend");
        }
      }
    }
    // a pro after a few ranked duels: a showmatch settles it (rivals plugin); never on a match day
    const rivals = ctx.services.get("rivals");
    if (rivals && typeof rivals.challenge === "function" && d.rivalQueue.length && !officialToday(state)) {
      const q = d.rivalQueue.shift();
      if (q && W.daysBetween(q.date, today) <= 5) {
        const r = safe("rivals challenge", () => rivals.challenge({ from: q.pid, to: u.id, format: "1v1", why: "ranked", duels: q.duels }), null);
        if (r && r.ok) ctx.log.info(`ranked duels: pro ${q.pid} challenged the user (rivals)`);
      }
    }
    W.pruneUser(m);
  }

  /** the best pros of every ladder get a little fame too */
  function worldFame(state, d, w) {
    if (!fxOn(state)) return;
    const k = effects(state) === "light" ? 0.5 : 1;
    for (const mode of R.MODES) {
      const top = W.ladder(w, mode).slice(0, 10);
      for (const e of top) {
        if (e.kind !== "p") continue;
        const p = playerOf(state, e.id);
        if (p) followers(state, p, 0.15 * k, `top:${mode}:${p.id}`);
      }
    }
  }

  /** a new #1 in a mode makes the news (at most once a week) */
  function newsOfNo1(state, d, w) {
    // the free agents went out of ranked or came back (the setting): whoever is #1 now did not take it from anybody
    if (!!d.noFree !== noFree(state)) {
      d.noFree = noFree(state);
      d.no1 = {};
    }
    for (const mode of R.MODES) {
      const top = W.ladder(w, mode, { extra: isPlayer(state) ? [userLadderEntry(state, d, mode)] : [] })[0];
      if (!top) continue;
      const before = d.no1[mode];
      d.no1[mode] = top.key;
      if (!before || before === top.key) continue;
      if (d.no1News && W.daysBetween(d.no1News, state.currentDate) < 7) continue;
      if (top.kind === "u") continue; // the user's own #1 is a milestone of its own
      d.no1News = state.currentDate;
      const who = nameOf(state, w, top);
      const t = top.kind === "p" ? teamOf(state, (playerOf(state, top.id) || {}).teamId) : null;
      ctx.career.news(
        {
          headline: tx(top.kind === "r" ? X.T.no1Unknown : X.T.no1Pro, { name: who, mode: R.MODE_KEYS[mode] }),
          body: tx(X.T.no1Body, { name: who, mode: R.MODE_KEYS[mode], mmr: top.mmr, org: t ? t.name : tx(X.T.freeAgent) }),
          category: "league",
          ...(top.kind === "p" ? { playerId: top.id } : {}),
        },
        state
      );
      if (fxOn(state) && top.kind === "p") {
        const p = playerOf(state, top.id);
        if (p) followers(state, p, 3, `no1:${mode}`);
      }
    }
  }

  function nameOf(state, w, e) {
    if (!e) return "?";
    if (e.kind === "p") return (playerOf(state, e.id) || {}).name || "?";
    if (e.kind === "r") {
      const row = W.findRandom(w, e.id);
      return row ? row[1] : e.tag || "?";
    }
    if (e.kind === "u") return (userOf(state) || {}).name || "?";
    return e.tag || "?";
  }

  // ------------------------------------------------------------------ orgs notice the ladder

  function rosterMax() {
    try {
      return Number(ctx.game.get("league", "ROSTER_MAX")) || 7;
    } catch (e) {
      return 7;
    }
  }

  /** an org of the region with room, for whom the player is worth it */
  function clubFor(state, region, rating, rand) {
    const ai = league("aiManages");
    const list = state.teams.filter((t) => {
      if (!t || t.national || t.duelSide || !Array.isArray(t.playerIds) || t.region !== region) return false;
      if (ai ? !safe("aiManages", () => ai(state, t), false) : t.id === state.userTeamId) return false;
      if (t.playerIds.length >= Math.min(5, rosterMax() - 1)) return false;
      const ratings = t.playerIds.map((id) => playerOf(state, id)).filter((p) => p && !p.retired).map((p) => Number(p.rating) || 0).sort((a, b) => b - a);
      const weakest = ratings.slice(0, 3).pop() || 0;
      return rating >= weakest + 1;
    });
    if (!list.length) return null;
    return list[Math.floor(rand() * list.length) % list.length];
  }

  /** a random becomes a real player of the career (the game's makePlayer), not yet in a club */
  function makeRealPlayer(state, w, row, rand) {
    const make = league("makePlayer");
    if (!make) return null;
    const r = W.randomOf(row);
    const age = Math.max(16, Math.floor(W.ageOf(r.born, state.currentDate)));
    const skill = W.randomSkill(r.ceiling, W.ageOf(r.born, state.currentDate), r.prime);
    const rating = Math.round(R.clamp(R.ratingOfSkill(skill, 2), 50, 86));
    const id = state.players.reduce((max, x) => Math.max(max, Number(x && x.id) || 0), 0) + 1;
    const usedFn = league("usedNamesSet");
    const used = usedFn ? safe("usedNamesSet", () => usedFn(state), new Set()) : new Set(state.players.map((x) => x && x.name));
    let name = r.tag;
    if (used.has(name)) name = `${name}${id % 100}`;
    if (used.add) used.add(name);
    const pool = league("nationPool");
    let nation = null;
    if (pool) {
      const list = safe("nationPool", () => pool(state, r.region), []) || [];
      if (list.length) nation = list[Math.floor(rand() * list.length) % list.length];
    }
    const p = safe("makePlayer", () => make(rand, used, { id, teamId: -1, age, rating, name, nation }), null);
    if (!p || typeof p !== "object") return null;
    p.home = r.region;
    p.potential = Math.max(Number(p.potential) || rating, Math.round(R.clamp(R.ratingOfSkill(r.ceiling, 2), rating, 94)));
    p.rankedFrom = r.id;
    state.players.push(p);
    W.promoteRandom(w, r.id, id);
    return p;
  }

  function sign(state, p, club, rand, how) {
    const done = league("completeTransfer");
    const wage = league("wageFor");
    if (!done) return false;
    const w = wage ? safe("wageFor", () => Number(wage(p, state)) || p.wage, p.wage) : p.wage;
    return safe(
      "completeTransfer",
      () => {
        done(state, p, null, club, 0, how === "trial" ? 2 : 1 + Math.floor(rand() * 2), w, rand);
        return true;
      },
      false
    );
  }

  function orgsDay(state, d, w) {
    if (!fxOn(state) || setting("orgSignings", state) === false) return;
    const tw = league("transferWindow");
    const win = tw ? safe("transferWindow", () => tw(state), null) : null;
    if (!win || !win.open) return;
    if (d.orgs.season !== state.season) {
      d.orgs.season = state.season;
      d.orgs.count = 0;
    }
    if (d.orgs.count >= 8) return;
    if (d.orgs.last && W.daysBetween(d.orgs.last, state.currentDate) < 3) return;
    const rand = ctx.career.rand(`ranked:orgs:${state.currentDate}`);
    if (rand() >= (effects(state) === "light" ? 0.06 : 0.12)) return;
    // the best free agents and unknown players of the team ladders
    const cands = [];
    for (const mode of [2, 3]) {
      W.ladder(w, mode)
        .slice(0, 150)
        .forEach((e, i) => {
          if (e.kind === "p") {
            const p = playerOf(state, e.id);
            if (p && !p.retired && !p.isUser && p.teamId === -1) cands.push({ e, pos: i + 1, mode, p });
          } else if (e.kind === "r") {
            const row = W.findRandom(w, e.id);
            if (row && W.ageOf(row[3], state.currentDate) <= 25) cands.push({ e, pos: i + 1, mode, row });
          }
        });
    }
    if (!cands.length) return;
    cands.sort((a, b) => a.pos - b.pos);
    const c = cands[Math.floor(Math.pow(rand(), 2) * Math.min(cands.length, 40))];
    const region = c.p ? regionOf(state, c.p) : W.REGIONS[c.row[2]] || "eu";
    const rating = c.p ? Number(c.p.rating) || 60 : Math.round(R.clamp(R.ratingOfSkill(W.randomSkill(c.row[5], W.ageOf(c.row[3], state.currentDate), c.row[4] / 10), 2), 50, 86));
    const club = clubFor(state, region, rating, rand);
    if (!club) return;
    const p = c.p || makeRealPlayer(state, w, c.row, rand);
    if (!p) return;
    if (!sign(state, p, club, rand, "ai")) return;
    d.orgs.last = state.currentDate;
    d.orgs.count++;
    d.orgs.log.unshift({ date: state.currentDate, pid: p.id, name: p.name, club: club.id, pos: c.pos, mode: c.mode, from: c.p ? "fa" : "random" });
    if (d.orgs.log.length > 12) d.orgs.log.length = 12;
    const vars = { name: p.name, club: club.name, pos: c.pos, mode: R.MODE_KEYS[c.mode] };
    ctx.career.news({ headline: tx(c.p ? X.T.signedFaTitle : X.T.signedRandomTitle, vars), body: tx(c.p ? X.T.signedFaBody : X.T.signedRandomBody, vars), category: "transfer", teamId: club.id, playerId: p.id }, state);
    mediaPost(state, tx(X.T.signedPost, vars));
    ctx.career.remember({ type: "ranked:signed", text: `${club.name} signed ${p.name} from the ranked ladder`, players: [p.id], teams: [club.id], data: { pos: c.pos, mode: c.mode, from: c.p ? "fa" : "random" } });
    note(state, d, "signed", { pid: p.id, name: p.name, club: club.name, pos: c.pos, mode: c.mode });
    ctx.log.info(`ranked: ${club.name} signed ${p.name} (#${c.pos} ${R.MODE_KEYS[c.mode]}, ${c.p ? "free agent" : "unknown player"})`);
  }

  // ------------------------------------------------------------------ a ranked match: queue

  function rlStatus(state, mode) {
    if (setting("playInRL", state) === false) return { ok: false, why: "off" };
    if (!isPlayer(state)) return { ok: false, why: "career" };
    if (state.freeAgency || state.sacked) return { ok: false, why: "freeAgency" };
    if (!teamOf(state, state.userTeamId)) return { ok: false, why: "club" };
    if (!mainFn("playMatch")) return { ok: false, why: "game" };
    if (!LIVE_HOOKS.every((id) => ctx.hooks.has(id))) return { ok: false, why: "game" };
    if (state.pendingMatch != null) return { ok: false, why: "match" };
    if (mode && mode < 3) {
      // an older RL Career Hub (before 0.2.0-beta.38) plays every match in Rocket League as 3v3: no 1v1/2v2 there
      const size = league("teamSizeOf");
      if (!size || safe("teamSizeOf", () => size({ kickoff: true, teamSize: mode }), 3) !== mode) return { ok: false, why: "gameOld" };
      const rb = mainFn("rlbotAvailable");
      if (rb) {
        const ok = safe("rlbotAvailable", () => !!rb(), true);
        if (!ok) return { ok: false, why: "bots" };
      }
    }
    return { ok: true };
  }

  function entryInfo(state, w, e) {
    if (!e) return null;
    const base = { key: e.key, kind: e.kind, id: e.id, mmr: e.mmr };
    if (e.kind === "p") {
      const p = playerOf(state, e.id);
      const t = p ? teamOf(state, p.teamId) : null;
      return { ...base, name: p ? p.name : "?", org: t ? t.abbrev || t.name : null, orgName: t ? t.name : null, rating: p ? Number(p.rating) || null : null, followers: p ? p.followers || 0 : 0 };
    }
    if (e.kind === "r") {
      const row = W.findRandom(w, e.id);
      return { ...base, name: row ? row[1] : e.tag || "?", org: null, region: row ? W.REGIONS[row[2]] : e.region };
    }
    if (e.kind === "c") {
      const c = creatorOf(e.id);
      // the platform stands where a pro's org would (the match screen shows it as a tag)
      return { ...base, name: c ? c.name : String(e.id || "?"), org: c ? PLATFORM_NAME[c.platform] || null : null, orgName: null, region: c ? c.region : null, followers: c ? c.followers : 0, platform: c ? c.platform : null };
    }
    return { ...base, name: e.tag || "?", org: null, region: e.region };
  }

  // ------------------------------------------------------------------ creators of the scene in ranked

  const PLATFORM_NAME = { twitch: "Twitch", youtube: "YouTube", tiktok: "TikTok" };
  const creatorOf = (id) => safe("creator", () => (ctx.career.creators ? ctx.career.creators.get(id) : null), null);

  /** a creator in this match now and then (world.js withCreator; the "creators" setting says how often) */
  function addCreator(state, d, mode, userMmr, m, seq) {
    const roster = ctx.career.creators;
    const level = setting("creators", state);
    const chance = W.CREATOR_CHANCE[level] != null ? W.CREATOR_CHANCE[level] : W.CREATOR_CHANCE.normal;
    if (!roster || !chance) return null;
    if (!d.creatorSeen || typeof d.creatorSeen !== "object") d.creatorSeen = {};
    const e = W.withCreator(m, roster.list({ opponent: true }), {
      mode,
      userMmr,
      rand: ctx.career.rand(`ranked:creator:${state.currentDate}:${seq}`),
      chance,
      season: d.season && d.season.n ? d.season.n : 1,
      today: state.currentDate,
      seen: d.creatorSeen,
      mmrOfTier: R.mmrOfTier,
    });
    if (e) d.creatorSeen[e.id] = state.currentDate;
    return e;
  }

  /**
   * After a ranked game with a creator on the other side: the career remembers it, the creator's view of the user
   * moves (a good game earns respect either way, a win more), a win against a big one brings a little reach (their
   * audience saw it) and a news item when they are very big, and now and then the creator posts about it on Y
   * (y-social writes it in the creator's own style; without y-social there is no post).
   */
  function creatorAfter(state, d, p, res, u) {
    const e = (p.opps || []).find((x) => x.kind === "c");
    const c = e ? creatorOf(e.id) : null;
    if (!c || !u) return null;
    const won = !!res.won;
    const margin = P.marginOf(res.score, res.ot);
    const mode = R.MODE_KEYS[p.mode];
    ctx.career.remember({ type: "ranked:creator", text: `${u.name} ${won ? "beat" : "lost to"} ${c.name} in ${mode} ranked`, players: [u.id], data: { creator: c.id, won, score: res.score, mode: p.mode, margin } });
    note(state, d, "creator", { cid: c.id, name: c.name, platform: c.platform, won, mode: p.mode });
    if (!fxOn(state)) return { c, post: null };
    ctx.career.relate(c.key, u.id, won ? 1.5 : 0.6, won ? "ranked: beat them" : "ranked: a game against them");
    if (won) {
      const reach = Math.min(3, Math.round(Math.log10(1 + c.followers / 20000)));
      if (reach > 0) followers(state, u, effects(state) === "light" ? reach / 2 : reach, `creator:${c.id}`);
      if (c.followers >= 1000000 && margin !== "close") {
        const vars = { name: u.name, creator: c.name, mode, platform: PLATFORM_NAME[c.platform] || "" };
        ctx.career.news({ headline: tx(X.T.creatorNewsTitle, vars), body: tx(X.T.creatorNewsBody, vars), category: "player", playerId: u.id }, state);
      }
    }
    // a post: more likely after a win (it makes the better story), at most one ranked post a day
    const today = state.currentDate;
    if (!c.posts || d.postDay === today || d.yDay === today) return { c, post: null };
    const rand = ctx.career.rand(`ranked:creator-post:${p.id}:${today}`);
    if (rand() >= (won ? 0.6 : 0.35)) return { c, post: null };
    const svc = ctx.services.get("y-posts");
    if (!svc || typeof svc.post !== "function") return { c, post: null };
    const id = safe("creator post", () => svc.post({ creator: c.id, kind: "creator", vars: { sit: won ? "lost_to_you" : "beat_you", mode: p.mode, score: res.score, ot: !!res.ot, margin, userWon: won }, mention: true }), null);
    if (id != null && id !== false) {
      d.postDay = today;
      ctx.log.info(`ranked: ${c.name} posted about the game (${won ? "lost" : "won"})`);
    }
    return { c, post: id != null && id !== false ? id : null };
  }

  /** this hub is a friend in a co-op party (another hub's career): { host, mode, mates, ... } or null */
  const friendParty = () => {
    const s = CO().svc();
    return s && typeof s.friendParty === "function" ? safe("coop friend party", () => s.friendParty(), null) : null;
  };
  function queue(state, o) {
    if (!isPlayer(state)) return X.ERR("career");
    // in a friend's party only the host searches: a search here would be a game of this career alone, with a bot
    const fp = friendParty();
    if (fp && fp.kind !== "career") return X.ERR("coopFriend");
    const d = data(state);
    const w = world(state, d);
    const mode = Number(o && o.mode);
    if (!R.MODES.includes(mode)) return X.ERR("mode");
    if (!d.me.start) return X.ERR("start");
    if (ctx.game.matchRunning()) return X.ERR("match");
    // a match that was found is played (in Rocket League or simulated): no new search over it, like in the real game
    if (d.pending && (d.pending.started || d.pending.found)) return X.ERR(d.pending.started ? "busy" : "locked");
    // how the user plays it, chosen before the search: in Rocket League (default) or the quick sim (daily cap)
    const how = o && o.how === "sim" ? "sim" : "rl";
    const roadSvc = ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null;
    const roadRules = roadSvc && typeof roadSvc.pacingRules === "function" ? roadSvc.pacingRules(state) : null;
    if (roadRules && roadRules.locked && !roadRules.ok) return X.ERR("simCap");
    if (how === "sim" && simsToday(state, d) >= simCap(state)) return X.ERR("simCap");
    const u = userOf(state);
    const mm = W.userMode(d.me, mode);
    if (mm.mmr == null) mm.mmr = d.me.start[mode] != null ? d.me.start[mode] : suggestedStart(state, mode);
    if (d.me.party && d.me.party.since !== state.currentDate) safe("party end", () => endParty(state, d, "day"));
    // an invite of a friend taken ("Play together"): that is a party now, for the rest of the day
    if (o && o.with != null && mode >= 2 && partyIds(d).length < Math.min(W.PARTY.maxMates, mode - 1)) {
      const inv = d.me.invites.find((x) => x.pid === Number(o.with));
      if (inv && W.statsOf(w, "p" + inv.pid, mode)) {
        startParty(state, d, inv.pid, "invite");
      }
    }
    // the party queues with the user: one mate (2v2, or 3v3 with a third from the queue) or two (3v3, a 3-stack)
    let fixed = [];
    for (const pid of partyIds(d)) if (!isPro(state, playerOf(state, pid)) || !w.pros[pid]) safe("party mate gone", () => dropMate(state, d, pid, "gone"));
    const pids = partyIds(d);
    if (pids.length) {
      if (mode === 1) return X.ERR("party1");
      if (pids.length + 1 > mode) return X.ERR("party2");
      for (const pid of pids) {
        const s = W.statsOf(w, "p" + pid, mode);
        if (!s) return X.ERR("partyMode");
        // Rocket League's one rule: two players in 3v3 (the third from the queue) at most 3 ranks apart
        if (mode === 3 && pids.length === 1 && W.rankGap(s.mmr, mm.mmr, 3) > W.PARTY.ranks3) return X.ERR("partyRanks");
        fixed.push({ key: "p" + pid, kind: "p", id: pid, mmr: s.mmr });
      }
    }
    // with a co-op friend: both play it in Rocket League, and their game has to be ready
    const coopWhy = CO().queueCheck(state, d, how);
    if (coopWhy) return X.ERR(coopWhy);
    const seq = (d.me.seq = (Number(d.me.seq) || 0) + 1);
    const rand = ctx.career.rand(`ranked:queue:${state.currentDate}:${seq}`);
    // solo: a partner the user gets on with may land in his team (they play at the same hours, near the same MMR)
    let met = null;
    if (!fixed.length && mode >= 2 && setting("parties", state) !== false) {
      met = safe("pal in queue", () => palInQueue(state, d, w, mode, mm.mmr, ctx.career.rand(`ranked:pal:${state.currentDate}:${seq}`)), null);
      if (met) fixed = [met];
    }
    // now and then a known duo or trio (team-mates or friends among the pros) is the other team
    // a party searches with its party MMR, weighted towards its strongest player (as in Rocket League)
    const searchMmr = pids.length ? W.partyMmr([mm.mmr, ...fixed.map((e) => e.mmr)], champOf(mode)) : mm.mmr;
    const group = safe("known group", () => knownGroup(state, d, w, mode, searchMmr, fixed, ctx.career.rand(`ranked:group:${state.currentDate}:${seq}`)), null);
    const proRegion = new Map();
    const entryRegion = (e) => {
      if (!e || e.kind !== "p") return null;
      if (!proRegion.has(e.id)) proRegion.set(e.id, regionOf(state, playerOf(state, e.id)));
      return proRegion.get(e.id);
    };
    const m = W.makeMatch(w, mode, searchMmr, rand, { mates: fixed, opps: group ? group.list : [], salt: `${state.currentDate}:${seq}`, region: regionOf(state, u), regionOf: entryRegion, searching: searchingShare(state), skip: CO().skipKeys(state, d) });
    // now and then a creator of the scene whose level fits the user's MMR (the shared roster, ctx.career.creators)
    // (not in a match with a known group: the creator would take one of their places)
    if (!group) safe("ranked creator", () => addCreator(state, d, mode, searchMmr, m, seq));
    // everybody's form for this match ("Tagesform"): rolled once, the same in Rocket League and in the quick sim
    const formRand = ctx.career.rand(`ranked:form:${state.currentDate}:${seq}`);
    const formOf = (e) => {
      if (e.kind === "p") {
        const p = playerOf(state, e.id);
        const c = p ? ctx.career.peekCondition(p) : {};
        return W.matchForm(formRand, { mind: c.mind, fatigue: c.fatigue });
      }
      const row = e.kind === "r" ? W.findRandom(w, e.id) : null;
      return W.matchForm(formRand, { spread: row ? W.spreadOf(row[7] / 100) : 1 });
    };
    const uc = ctx.career.peekCondition(u);
    const myForm = W.matchForm(formRand, { mind: uc.mind, fatigue: uc.fatigue });
    // near the top the opponents come in their better form on average (rating.topAir)
    const pos = userPosition(state, d, w, mode, null);
    const air = airFor(state, pos);
    const withForm = (list, bias) => list.map((e) => ({ ...entryInfo(state, w, e), form: Math.round(R.clamp(formOf(e) + bias, -W.FORM.max, W.FORM.max) * 10) / 10 }));
    d.pending = {
      id: `rk${seq}`,
      mode,
      created: state.currentDate,
      queuedAt: Date.now(),
      userMmr: mm.mmr,
      partyMmr: pids.length ? searchMmr : null,
      myForm,
      duo: fixed.length ? fixed[0].id : null,
      party: fixed.length && pids.length ? fixed.map((e) => e.id) : null,
      met: met ? met.id : null,
      group: group ? { kind: group.kind, club: group.club, ids: group.list.map((e) => e.id) } : null,
      // a party mate on a losing run plays tilted (world.tiltForm): his form drops, the match screen says so
      mates: withForm(m.mates, 0).map((e) => {
        const x = e.kind === "p" && !isCoop(playerOf(state, e.id)) ? mateOf(d, e.id) : null;
        const tf = x ? W.tiltForm(x.run) : 0;
        return tf ? { ...e, form: Math.round(R.clamp(e.form + tf, -W.FORM.max, W.FORM.max) * 10) / 10, tilt: true } : e;
      }),
      opps: withForm(m.opps, air.form),
      pos,
      how,
      // the search time of this queue (the window shows it running, like the game's queue clock)
      wait: R.searchTime(pos, new Date().getHours(), rand()),
      found: false,
      failed: false,
      fixtureId: null,
      started: false,
    };
    if (CO().coopMates(state, d).length) CO().phase("searching", mode, guestView(state, d));
    // the shared queue: friends of the career searching this mode now may land in this match
    if (how === "rl") safe("queue merge", () => tryMerge(state, d));
    return { ok: true, match: pendingView(state, d) };
  }

  /** the match as the co-op friends' guest screens show it (the host's screen, trimmed): the teams with the host as
   *  "me", the stakes, the search's length and the countdown (coop party.js viewOf cleans it on the friend's side) */
  function guestView(state, d) {
    const v = safe("guest view", () => pendingView(state, d), null);
    const p = d.pending;
    if (!v || !p || !v.me) return null;
    return { mode: p.mode, blueName:v.blueName, orangeName:v.orangeName, me: v.me, mates: v.mates, opps: v.opps, chance: v.chance, winGain: v.winGain, lossCost: v.lossCost, wait: v.wait, autoStart: v.autoStart };
  }
  const clanService = () => ctx.services.has("clan-tag") ? ctx.services.get("clan-tag") : null;
  const clanName = (s,p) => clanService()?.name(s,p.id,p.name) || p.name;
  function clanMatch(s,p) {
    return safe("clan match", () => clanService()?.match(s,p), null);
  }

  /** everybody in a found match for Rocket League's own scoreboard: the name in the game, the one with the clan tag, the
   *  MMR and the rank (car-presets board.boardNames). The user's own rating stays hidden in placement matches */
  function boardPeople(state, p) {
    if (!p || p.scrim != null) return [];
    const clans = clanMatch(state, p);
    const row = (e, side, k) => {
      const plain = gameNameOf(e) || "?";
      const name = (clans && clans[side].gameNames[k]) || plain;
      const rank = R.rankOf(e.mmr, p.mode);
      return { name, show: (clans && clans[side].names[k]) || name, mmr: e.mmr, i: rank ? rank.i : -1 };
    };
    const u = userOf(state);
    const placed = R.placement(W.userMode(data(state).me, p.mode).placed, placements(state)).done && p.userMmr != null;
    return [
      ...(u && placed ? [row({ kind: "u", name: u.name, mmr: p.userMmr }, "blue", 0)] : []),
      ...p.mates.map((e, k) => row(e, "blue", k + 1)),
      ...p.opps.map((e, k) => row(e, "orange", k)),
    ];
  }

  function pendingView(state, d) {
    const p = d.pending;
    if (!p) return null;
    // the user's side: party members at the party MMR (weighted towards the strongest), random mates at their own
    const teamW = W.teamMmr(p.userMmr, p.mates, p.party, champOf(p.mode));
    const mine = Array.isArray(p.party) && p.party.length ? W.sideMmr(p.userMmr, teamW) : teamW;
    const theirs = R.avg(p.opps.map((x) => x.mmr));
    const u = userOf(state);
    const mm = W.userMode(d.me, p.mode);
    const pl = R.placement(mm.placed, placements(state));
    const ut = u ? teamOf(state, u.teamId) : null;
    const w = world(state, d);
    const mmrCache = new Map();
    const posFor = (mmrVal, reg) => {
      if (mmrVal == null || !Number.isFinite(Number(mmrVal))) return null;
      const key = reg || "*";
      if (!mmrCache.has(key)) mmrCache.set(key, sortedMmrs(state, w, p.mode, reg || null));
      const res = R.position(Number(mmrVal), mmrCache.get(key), p.mode, { dense: W.denseOf(w), top: w.top, share: reg ? W.REGION_SHARE[reg] || 0.1 : 1 });
      const n = typeof res === "number" ? res : res && typeof res.pos === "number" ? res.pos : NaN;
      return Number.isFinite(n) ? Math.round(n) : null;
    };
    // for the match screen: each player's rank, region, peak, trend and the record with the user (the form stays hidden)
    const show = (e, rec) => {
      const pro = e.kind === "p" ? playerOf(state, e.id) : null;
      const st = e.kind === "p" || e.kind === "r" ? W.statsOf(w, e.key, p.mode) : null;
      const r = rec && rec[e.key];
      const reg = e.region || (pro ? regionOf(state, pro) : null);
      return {
        key: e.key,
        kind: e.kind,
        id: e.id,
        name: e.name,
        mmr: e.mmr,
        worldPos: posFor(e.mmr, null),
        regionPos: reg ? posFor(e.mmr, reg) : null,
        tier: R.rankOf(e.mmr, p.mode).i,
        div: R.rankOf(e.mmr, p.mode).div,
        org: e.org || null,
        orgName: e.orgName || null,
        // without free agents in ranked an unknown player is not called one ("real": of the user's list)
        noClub: noFree(state) && (e.kind === "a" || e.kind === "r") ? (e.kind === "r" && W.isReal(w, e.id) ? "real" : "unknown") : null,
        region: reg,
        peak: st ? st.peak : null,
        peakRank: st ? peakRank(st.peak, p.mode) : null,
        trend: st ? st.mmr - st.prev : null,
        games: st ? st.games : null,
        rec: Array.isArray(r) ? [r[0] | 0, r[1] | 0] : null,
        age: pro ? pro.age || null : null,
        rating: pro ? Number(pro.rating) || null : null,
        creator: e.kind === "c" ? { platform: e.platform || null, followers: Number(e.followers) || 0 } : null,
        party: Array.isArray(p.party) && e.kind === "p" && p.party.includes(e.id),
        tilt: !!e.tilt,
        crew: e.kind === "p" ? crewOf(e.id) : null,
        met: p.met != null && e.kind === "p" && e.id === p.met,
        chem: rec === d.me.duo && e.kind === "p" && u ? chemOf(u.id, e.id) : null,
      };
    };
    const clans = clanMatch(state,p);
    const air = airFor(state, p.pos);
    const bonus = W.nextStreakBonus(d.me, p.mode, placements(state), streakLevel(state));
    return {
      id: p.id,
      mode: p.mode,
      me: u
        ? {
            key: "u",
            kind: "u",
            id: u.id,
            name: clans?.blue.names[0] || u.name,
            mmr: p.userMmr,
            worldPos: pl.done ? posFor(p.userMmr, null) : null,
            regionPos: pl.done && u ? posFor(p.userMmr, regionOf(state, u)) : null,
            tier: pl.done ? R.rankOf(p.userMmr, p.mode).i : -1,
            div: pl.done ? R.rankOf(p.userMmr, p.mode).div : 0,
            placement: pl,
            org: ut ? ut.abbrev || ut.name : null,
            orgName: ut ? ut.name : null,
            region: regionOf(state, u),
            peak: mm.peak,
            peakRank: pl.done ? peakRank(mm.peak, p.mode) : null,
            streak: mm.streak || 0,
            hist: (mm.hist || []).slice(0, 5),
            rec: [mm.w || 0, mm.l || 0],
            pos: p.pos || null,
          }
        : null,
      blueName: clans?.blue.name, orangeName: clans?.orange.name,
      mates: p.mates.map((e,i) => ({...show(e,d.me.duo), name:clans?.blue.names[i+1] || e.name})),
      opps: p.opps.map((e,i) => ({...show(e,d.me.h2h), name:clans?.orange.names[i] || e.name})),
      party: Array.isArray(p.party) && p.party.length ? { ids: p.party, id: p.party[0], name: p.party.map((id) => clanName(state,playerOf(state,id) || {}) || "?").join(" & "), mmr: W.partyMmr([p.userMmr, ...p.mates.filter((e) => p.party.includes(e.id)).map((e) => e.mmr)], champOf(p.mode)) } : null,
      group: p.group ? { kind: p.group.kind, club: p.group.club ? (teamOf(state, p.group.club) || {}).name || null : null, names: p.group.ids.map((id) => (playerOf(state, id) || {}).name || "?") } : null,
      userMmr: p.userMmr,
      chance: Math.round(R.expected(mine, theirs, p.mode) * 100),
      winGain: R.delta(mine, theirs, true, (d.me.modes[p.mode] || {}).u == null ? 1 : d.me.modes[p.mode].u, p.mode, pl.done ? air.gain : kMul(state)) + bonus,
      streakBonus: bonus,
      lossCost: R.delta(mine, theirs, false, (d.me.modes[p.mode] || {}).u == null ? 1 : d.me.modes[p.mode].u, p.mode, pl.done ? air.loss : kMul(state)),
      air: pl.done && air.rule ? air : null,
      // the real queue near the top: the user's team is the clear favourite (few were searching at his level)
      favourite: pl.done && !air.rule && mine - theirs >= 40 && (p.pos || 1e9) <= 3000,
      autoStart: autoStartSecs(state),
      how: p.how === "sim" ? "sim" : "rl",
      wait: Number(p.wait) || R.SEARCH.min,
      found: !!p.found,
      failed: !!p.failed,
      started: !!p.started,
      fixtureId: p.fixtureId,
      // played together with co-op friends: the start's step (game, lobby, joining, bots, kickoff, playing)
      coop: p.coop ? { stage: p.coop.stage || "game", msg: p.coop.msg || "", why: p.coop.why || "", friends: (p.coop.friends || []).map((id) => (playerOf(state, id) || {}).name || "?") } : CO().coopMates(state, d).length ? { stage: null, msg: "", why: "", friends: CO().coopMates(state, d).map((id) => (playerOf(state, id) || {}).name || "?") } : null,
    };
  }

  // ------------------------------------------------------------------ a ranked match: the result

  /** the skill of one entry of a match today (for the quick simulation) */
  function entrySkill(state, w, e, mode) {
    if (e.kind === "p") {
      const p = playerOf(state, e.id);
      if (p) return W.proSkill(w, p.id, mode, { rating: Number(p.rating) || 60, form: Number(p.form) || 0, cond: { mind: 70, fatigue: 20, fitness: 85 } });
    }
    if (e.kind === "r") {
      const row = W.findRandom(w, e.id);
      if (row) {
        const r = W.randomOf(row);
        const team = W.randomSkill(r.ceiling, W.ageOf(r.born, state.currentDate), r.prime);
        // on the world's scale like everybody else (without it an unknown player beat better pros in 3v3, whose top is narrow)
        return mode === 1 ? W.soloOf(team) + r.soloOff : W.toWorld(w, mode, team);
      }
    }
    return e.mmr;
  }

  function simulate(state, d) {
    const w = world(state, d);
    const p = d.pending;
    const u = userOf(state);
    const pp = R.perPoint(p.mode);
    // compared on the compact scale, where a rating point is worth the same everywhere (the world's top is stretched)
    const flat = (v) => W.fromWorld(w, p.mode, v);
    const skill = (e) => flat(entrySkill(state, w, e, p.mode)) + (Number(e.form) || 0) * pp;
    // a pro mate plays with his chemistry with the user, as his bot does in Rocket League (bot-tuning)
    const mateSkill = (e) => skill(e) + (e.kind === "p" && u ? W.chemForm(chemOf(u.id, e.id)) * pp : 0);
    const mine = R.avg([flat(userSkill(state, u, p.mode)) + (Number(p.myForm) || 0) * pp, ...p.mates.map(mateSkill)]);
    const theirs = R.avg(p.opps.map(skill));
    const rand = ctx.career.rand(`ranked:sim:${p.id}:${state.currentDate}`);
    return W.simulateGame(mine, theirs, p.mode, rand);
  }

  /**
   * The user's ranked numbers over every game (the titles' trackers count them): games, wins, and goals, assists,
   * saves, shots and MVPs of the games played in Rocket League. The first time, the games still in the log count.
   */
  function totalsOf(m) {
    if (!m.totals || typeof m.totals !== "object") {
      m.totals = { games: 0, wins: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0 };
      for (const e of m.log || []) addTotals(m, e, true);
    }
    return m.totals;
  }
  function addTotals(m, e, seeding) {
    const t = seeding ? m.totals : totalsOf(m);
    t.games++;
    if (e.won) t.wins++;
    const l = e.line;
    if (!l) return;
    t.goals += Number(l.goals) || 0;
    t.assists += Number(l.assists) || 0;
    t.saves += Number(l.saves) || 0;
    t.shots += Number(l.shots) || 0;
    if (l.mvp) t.mvps++;
  }

  /** apply a finished ranked game: MMR, world, relations, condition, milestones */
  function resolve(state, d, res) {
    const p = d.pending;
    const w = world(state, d);
    const u = userOf(state);
    const mode = p.mode;
    const m = d.me;
    const mm = W.userMode(m, mode);
    // the user's team at its party MMR (weighted towards the strongest); in a party each member's own change goes
    // by his side: halfway between his own MMR and the team's (lower ranked: more for a win, less for a loss)
    const queuedTogether = Array.isArray(p.party) && p.party.length > 0;
    const teamW = W.teamMmr(mm.mmr, p.mates, p.party, champOf(mode));
    const teamMmr = queuedTogether ? W.sideMmr(mm.mmr, teamW) : teamW;
    const oppMmr = R.avg(p.opps.map((e) => e.mmr));
    const posBefore = userPosition(state, d, w, mode, null);
    const air = airFor(state, posBefore);
    const out = W.applyUserGame(m, mode, { won: res.won, teamMmr, oppMmr, placements: placements(state), air, streak: streakLevel(state), rewardWins: rewardWins(state) });
    // the world players of the match move too (their own uncertainty)
    const moveWorld = (list, mates) => {
      for (const e of list) {
        if (e.kind !== "p" && e.kind !== "r") continue;
        const s = W.statsOf(w, e.key, mode);
        if (!s) continue;
        const side = !mates ? oppMmr : queuedTogether && p.party.includes(e.id) ? W.sideMmr(s.mmr, teamW) : teamW;
        const dd = R.delta(side, mates ? oppMmr : teamW, mates ? !!res.won : !res.won, s.u, mode, kMul(state));
        e.moved = dd;
        const row = e.kind === "p" ? w.pros[e.id] : W.findRandom(w, e.id);
        if(row && e.kind==="p" && ctx.services.has("road-to-pro") && ctx.services.get("road-to-pro")?.reserved?.(state)) logSession(d,state.currentDate,e.id,mode,mates?res.won:!res.won,dd,s.mmr);
        if (row) W.setMode(row, e.kind === "p" ? 0 : W.RND_HEAD, mode, { mmr: s.mmr + dd, u: R.afterGame(s.u), peak: Math.max(s.peak, s.mmr + dd), prev: s.prev, games: s.games + 1 });
      }
    };
    moveWorld(p.mates, true);
    moveWorld(p.opps, false);
    commit(d, w);
    // head-to-head and duos
    for (const e of p.opps) if (e.kind === "p" || e.kind === "r" || e.kind === "c") (m.h2h[e.key] = m.h2h[e.key] || [0, 0])[res.won ? 0 : 1]++;
    for (const e of p.mates) if (e.kind === "p" || e.kind === "r") (m.duo[e.key] = m.duo[e.key] || [0, 0])[res.won ? 0 : 1]++;
    // the day's load and the head
    m.today = m.today && m.today.date === state.currentDate ? m.today : { date: state.currentDate, games: 0, sims: 0, real: 0 };
    m.today.games++;
    if (res.how === "sim") m.today.sims++;
    else m.today.real++;
    m.week.games = (m.week.games || 0) + 1;
    if (res.won) m.week.wins = (m.week.wins || 0) + 1;
    const fx = { fatigue: 0, mind: 0, followers: 0, fans: 0 };
    // the party mate of this game (still in the party): a friend makes a win more fun and a loss lighter
    const partyNow = Array.isArray(p.party) ? p.party.filter((id) => mateOf(d, id)) : [];
    const inParty = partyNow.length > 0;
    const friend = partyNow.some((id) => chemOf(u.id, id) >= 20);
    if (fxOn(state)) {
      const cost = W.grindCost(m.today.games, grindLimit(state), { real: res.how === "rl", strength: effects(state) });
      fx.fatigue = cost.fatigue;
      fx.mind = Math.round((cost.mind + W.moodAfter(res.won, mm.streak, effects(state), friend)) * 10) / 10;
      ctx.career.nudge(u, { fatigue: fx.fatigue, mind: fx.mind }, res.won ? "ranked win" : "ranked loss");
      fx.over = cost.over;
      relationsAfter(state, d, w, p, res, u);
      if (res.how === "rl") {
        fx.fans += res.chat || 0;
        safe("chat effects", () => quickAfter(state, d, p, u, res.chat));
      }
      // ranked on a match day: one game is a warm-up, four and more is grinding (the coach notices both)
      fx.matchDay = safe("match day", () => matchDay(state, d, u), null);
    }
    const party = inParty ? safe("party", () => partyAfter(state, d, p, res, u), null) : null;
    const placedNow = out.placedNow;
    const placed = R.placement(mm.placed, placements(state)).done;
    const posAfter = placed ? userPosition(state, d, w, mode, null) : null;
    const entry = {
      id: p.id,
      d: state.currentDate,
      mode,
      won: !!res.won,
      score: res.score,
      ot: !!res.ot,
      delta: out.delta,
      bonus: out.bonus || 0,
      mmr: out.after,
      // still placing in this mode after the game: Rocket League shows no MMR yet (the history says "Placement")
      pl: !placed,
      how: res.how,
      mates: p.mates.map((e) => ({ key: e.key, name: e.name })),
      opps: p.opps.map((e) => ({ key: e.key, name: e.name })),
      line: res.line || null,
    };
    if (res.forfeit && res.forfeit.mine) entry.ffMine = true;
    else if (res.forfeit) entry.ff = res.forfeit.votes || 1;
    addTotals(m, entry);
    m.log.unshift(entry);
    const milestones = placed ? milestonesAfter(state, d, w, mode, out, posBefore, posAfter, fx) : [];
    if (placed) passes(state, d, w, mode, out.before, out.after);
    // a creator in the match: their reaction first (it is the better story), the usual rare post after it
    safe("ranked creator", () => creatorAfter(state, d, p, res, u));
    const roadSvc = ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null;
    if (roadSvc && typeof roadSvc.onRankedMatch === "function") {
      safe("road ranked match", () =>
        roadSvc.onRankedMatch(state, {
          mode,
          won: !!res.won,
          delta: Math.round(out.delta || 0),
          carry: Boolean(res.line && (res.line.mvp || (res.line.goals || 0) >= 3 || (res.line.score || 0) >= 850)),
          mates: (p.mates || []).map((e) => ({ name: e.name, mmr: e.mmr, playerId: e.kind === "p" ? e.id : null, delta: Number(e.moved) || 0 })),
        })
      );
    }
    safe("ranked post", () => rankedPost(state, d, p, res, out, placed && !placedNow, u));
    if (out.rewardLevel != null) {
      ctx.career.remember({ type: "ranked:reward", text: `${u.name}: season reward level ${W.REWARD.groups[out.rewardLevel]}`, players: [u.id], data: { level: out.rewardLevel, season: seasonOf(state, d, w).n } });
      note(state, d, "reward", { level: out.rewardLevel, tier: W.rewardTier(out.rewardLevel), s: seasonOf(state, d, w).n });
    }
    W.pruneUser(m);
    d.pending = null;
    const rb = R.rankOf(out.before, mode);
    const ra = R.rankOf(out.after, mode);
    const clans = clanMatch(state,p);
    const rated = (e,name) => {
      const mmr = W.statsOf(w, e.key, mode)?.mmr ?? e.mmr;
      const { i, div } = R.rankOf(mmr, mode);
      return { key: e.key, name: name || e.name, mmr, i, div };
    };
    const result = {
      ok: true,
      ...entry,
      playerName: clans?.blue.names[0] || u?.name,
      blueName: clans?.blue.name, orangeName: clans?.orange.name,
      mates: p.mates.map((e,i)=>rated(e,clans?.blue.names[i+1])),
      opps: p.opps.map((e,i)=>rated(e,clans?.orange.names[i])),
      events: res.events || [],
      mvpId: res.mvpId,
      placed,
      placedNow,
      placement: R.placement(mm.placed, placements(state)),
      before: out.before,
      rankBefore: { i: out.rankBefore.i, div: out.rankBefore.div, lo: rb.lo, hi: rb.hi },
      rankAfter: { i: out.rankAfter.i, div: out.rankAfter.div, lo: ra.lo, hi: ra.hi },
      lines: res.lines || null,
      forfeit: res.forfeit || null,
      pos: posAfter,
      posBefore,
      streak: mm.streak,
      // the next win's streak bonus (shown on the result: "keep it going")
      nextBonus: W.nextStreakBonus(m, mode, placements(state), streakLevel(state)),
      effects: fx,
      milestones,
      // the season reward level: the wins towards the next one, and the level this win reached (else null)
      reward: { ...W.rewardOf(m, rewardWins(state)), of: rewardWins(state), reached: out.rewardLevel == null ? null : out.rewardLevel },
      party,
      today: m.today.games,
      limit: grindLimit(state),
    };
    // Use the rating that actually searched for this game, before the result.
    const lobbyTier = R.rankOf(p.partyMmr ?? p.userMmr, mode).i;
    if (clans && result.lines) {
      for (const [key, side] of [["mine","blue"],["theirs","orange"]]) {
        const rows = side === "blue" ? [{id:u.id,name:u.name},...p.mates] : p.opps;
        for (const line of result.lines[key] || []) {
          const i = rows.findIndex(e=>e.id===line.id || e.name===line.name);
          if (i>=0) line.name = clans[side].names[i];
        }
      }
    }
    // rankBefore/rankAfter (tier index), placed/placedNow and the known pros and creators across the table: the
    // stream chat (creator-hub) reacts to a rank up, a derank, the end of the placements and a pro in the lobby
    ctx.events.emit("ranked:game", { clanMates: p.mates.filter((e) => e.kind === "p").map((e) => e.id), mode, lobbyTier, won: !!res.won, delta: out.delta, bonus: out.bonus || 0, streak: mm.streak, mmr: out.after, pos: posAfter, party: Array.isArray(p.party) ? p.party : null, rankBefore: out.rankBefore.i, rankAfter: out.rankAfter.i, placed, placedNow, vs: starsIn(p.opps) });
    return result;
  }

  /** an official match of the user's club today that is not played yet */
  function officialToday(state) {
    return (state.fixtures || []).some((f) => f && !f.played && !f.rlcRanked && f.date === state.currentDate && (f.homeId === state.userTeamId || f.awayId === state.userTeamId));
  }

  function quickAfter(state, d, p, u, value) {
    const m = d.me;
    m.chatCooldown = Math.max(0, (m.chatCooldown || 0) - 1);
    if (!value) return;
    const why = value > 0 ? "ranked: sportsmanship" : "ranked: chat spam";
    ctx.career.relate("fans", u.id, value, why);
    const players = [...p.mates, ...p.opps].filter(e => e.kind === "p")
      .map(e => playerOf(state, e.id)).filter(q => q && !isCoop(q) && q.id !== u.id);
    for (const q of players) ctx.career.relate(q.id, u.id, 3 * value, why);
    if (!players.length || m.chatCooldown) return;
    const rand = ctx.career.rand("ranked:chat:" + p.id);
    if (rand() >= 0.2) return;
    const q = players[Math.floor(rand() * players.length)];
    m.chatCooldown = 4;
    if (value > 0 && !m.party && setting("parties", state) !== false && !m.invites.some(x => x.pid === q.id) && rand() < 0.5) {
      m.invites.unshift({ pid: q.id, mode: 2, why: "quick", at: state.currentDate, until: W.addDays(state.currentDate, 2) });
      note(state, d, "invite", { pid: q.id, name: q.name, mode: 2, why: "quick" });
      return;
    }
    d.postDay = state.currentDate;
    const tag = "@" + handleOf(u.name);
    proPost(state, q, value > 0
      ? { en: "gg " + tag + ", thanks for the good vibes in ranked!", de: "gg " + tag + ", danke für die gute Stimmung in Ranked!" }
      : { en: tag + " can we skip the quick chat spam next game?", de: tag + " nächstes Spiel bitte ohne Schnellchat-Spam." },
      true, { family: "ranked" });
  }

  function relationsAfter(state, d, w, p, res, u) {
    const close = Array.isArray(res.score) && Math.abs(res.score[0] - res.score[1]) <= 1;
    for (const e of p.mates) {
      if (e.kind !== "p") continue;
      // the party mate: a little more for the first games of the day, less once the night gets long
      const pm = Array.isArray(p.party) && p.party.includes(e.id) ? mateOf(d, e.id) : null;
      const r = pm ? W.partyRelation(res.won, close, (Number(pm.g) || 0) + 1, chemOf(u.id, e.id)) : W.mateRelation(res.won, close);
      const why = pm ? (res.won ? "ranked: won together in a party" : "ranked: lost together in a party") : res.won ? "ranked: won together" : "ranked: lost together";
      ctx.career.relate(e.id, u.id, r.toUser, why);
      ctx.career.relate(u.id, e.id, r.toMate, why);
    }
    if (p.mode !== 1) return;
    for (const e of p.opps) {
      if (e.kind !== "p") continue;
      // a 1v1 duel: the loser does not forget it
      ctx.career.relate(e.id, u.id, res.won ? -1.2 : 0.3, res.won ? "ranked: lost a 1v1 duel" : "ranked: won a 1v1 duel");
      ctx.career.relate(u.id, e.id, res.won ? 0.3 : -1, res.won ? "ranked: won a 1v1 duel" : "ranked: lost a 1v1 duel");
      const h = d.me.h2h[e.key] || [0, 0];
      // a few duels in: a showmatch settles it (rivals plugin; the next one after three more duels)
      if (h[0] + h[1] - (Number(d.asked[e.id]) || 0) < W.REMATCH_AFTER || d.rivalQueue.some((q) => q.pid === e.id)) continue;
      if (ctx.career.rand(`ranked:rematch:${p.id}:${e.id}`)() >= W.rematchChance(h, !!res.won, score(e.id, u.id))) continue;
      d.asked[e.id] = h[0] + h[1];
      d.rivalQueue.push({ pid: e.id, date: state.currentDate, duels: [h[0], h[1]] });
    }
    if (d.rivalQueue.length > 3) d.rivalQueue.splice(0, d.rivalQueue.length - 3);
  }

  // ------------------------------------------------------------------ parties: queue with a mate
  //
  // The user invites someone he knows: a team-mate of his club, a pro who follows him on Y, a ranked friend or an
  // old party partner. He answers by what he thinks of the user, how he feels, the MMR between them and his own
  // day (an official match). A yes is a party for the rest of the day (2v2, or 3v3 with a third from the queue).
  // What it does, through the shared career: the relation both ways (the chemistry squad cards, wellbeing and the
  // bots read), the mood after a game, the coach's week (team-mates grinding together), the timeline
  // ("ranked:party"), Y posts by the mate, and a free agent partner the user can recommend to his club.

  /** chemistry between the user and a player: the same formula as squad cards, wellbeing and bot-tuning */
  const chemOf = (uid, pid) => Math.round(((score(pid, uid) + score(uid, pid)) / 2) * 10) / 10;
  /** pros who follow the user on Y (the game's own list) */
  function followerIds(state) {
    const out = new Set();
    for (const f of (state.social && Array.isArray(state.social.followedBy) && state.social.followedBy) || []) {
      const k = f && String(f.key || "");
      if (k[0] === "p" && /^\d+$/.test(k.slice(1))) out.add(Number(k.slice(1)));
    }
    return out;
  }
  /** an official match of this player's club today, not played yet */
  function officialOf(state, p) {
    if (!p || p.teamId == null || p.teamId < 0) return false;
    return (state.fixtures || []).some((f) => f && !f.played && !f.rlcRanked && f.date === state.currentDate && (f.homeId === p.teamId || f.awayId === p.teamId));
  }
  /** the user's MMR in a mode (the start value before his first game) */
  function userMmrIn(state, d, mode) {
    const m = d.me.modes[mode];
    if (m && m.mmr != null) return m.mmr;
    return d.me.start && d.me.start[mode] != null ? d.me.start[mode] : suggestedStart(state, mode);
  }
  /** the invites of today (the count and who said no) */
  function askedToday(state, d) {
    if (!d.me.asked || d.me.asked.date !== state.currentDate) d.me.asked = { date: state.currentDate, n: 0, who: [] };
    return d.me.asked;
  }

  /** who the user can invite for a mode, with why he knows them and how they stand today */
  function partyCands(state, d, w, mode) {
    const u = userOf(state);
    if (!u) return [];
    const mine = userMmrIn(state, d, mode);
    const fans = followerIds(state);
    const asked = askedToday(state, d);
    const ids = new Map(); // pid -> { club, follows, friend, pal }
    const add = (pid, k) => {
      const id = Number(pid);
      if (!Number.isFinite(id) || id === u.id) return;
      const o = ids.get(id) || {};
      o[k] = true;
      ids.set(id, o);
    };
    if (u.teamId != null && u.teamId >= 0) for (const p of state.players) if (p && p.teamId === u.teamId) add(p.id, "club");
    for (const id of fans) add(id, "follows");
    for (const r of ctx.career.relations({ to: u.id })) if (/^\d+$/.test(r.from) && r.score >= 30) add(r.from, "friend");
    for (const k of Object.keys(d.me.pals || {})) add(k, "pal");
    for (const [k, rec] of Object.entries(d.me.duo || {})) if (k[0] === "p" && rec[0] + rec[1] >= 3 && score(Number(k.slice(1)), u.id) >= 10) add(k.slice(1), "pal");
    const out = [];
    for (const [id, why] of ids) {
      const p = playerOf(state, id);
      if (!isPro(state, p) || !w.pros[id] || isCoop(p)) continue;
      // no free agents in ranked: only one who is in the party, has asked the user, or is his friend from Discord
      if (isOut(state, p) && !p.rlcDiscordFriend && !partyIds(d).includes(id) && !d.me.invites.some((x) => x.pid === id)) continue;
      const s = W.statsOf(w, "p" + id, mode);
      const t = teamOf(state, p.teamId);
      const c = ctx.career.peekCondition(p);
      const gap = s ? Math.round(s.mmr - mine) : null;
      const r = s ? R.rankOf(s.mmr, mode) : null;
      const official = officialOf(state, p);
      let status = "ok";
      if (partyIds(d).includes(id)) status = "inParty";
      else if (!s) status = "mode";
      else if (asked.who.includes(id)) status = "asked";
      else if (c.fatigue >= 80) status = "tired";
      out.push({
        id,
        name: clanName(state,p),
        org: t ? t.abbrev || t.name : null,
        orgName: t ? t.name : null,
        fa: p.teamId === -1,
        club: !!why.club,
        follows: !!why.follows || fans.has(id),
        friend: !!why.friend,
        pal: (d.me.pals || {})[id] || null,
        mmr: s ? s.mmr : null,
        tier: r ? r.i : -1,
        div: r ? r.div : 0,
        gap,
        // Rocket League lets two queue 3v3 only within 3 ranks (with a third of the party it is fine)
        far3: mode === 3 && !partyIds(d).length && s ? W.rankGap(s.mmr, mine, 3) > W.PARTY.ranks3 : false,
        him: Math.round(score(id, u.id)),
        chem: chemOf(u.id, id),
        official,
        followers: p.followers || 0,
        crew: crewOf(id),
        status,
      });
    }
    // team-mates first, then the closest friends
    return out.sort((a, b) => Number(b.club) - Number(a.club) || b.chem - a.chem || b.followers - a.followers).slice(0, 40);
  }

  /** the mates of today's party: [pid] (one, or two for a 3-stack) */
  const partyIds = (d) => (d.me.party && Array.isArray(d.me.party.mates) ? d.me.party.mates.map((x) => Number(x.pid)) : []);
  const mateOf = (d, pid) => (d.me.party && Array.isArray(d.me.party.mates) ? d.me.party.mates.find((x) => Number(x.pid) === Number(pid)) || null : null);

  /** the party of today for the window: its mates, the day's record (id, name, chem: the first mate, for short views) */
  function partyView(state, d) {
    const pt = d.me.party;
    const u = userOf(state);
    if (!pt || !u || !partyIds(d).length) return null;
    const live = CO().mateStates(state, d);
    const mates = pt.mates.map((x) => {
      const p = playerOf(state, Number(x.pid));
      const t = p ? teamOf(state, p.teamId) : null;
      const coop = isCoop(p) ? live[Number(x.pid)] || { online: false, inParty: false, game: "off", why: "" } : null;
      return { id: Number(x.pid), name: p ? clanName(state,p) : "?", org: t ? t.abbrev || t.name : null, club: !!x.club, g: x.g || 0, w: x.w || 0, l: x.l || 0, run: x.run || 0, tilt: !coop && W.tiltForm(x.run) < 0, chem: chemOf(u.id, Number(x.pid)), chem0: Number(x.chem0) || 0, coop };
    });
    // the MMR the party searches with in 2v2 and 3v3 (weighted towards the strongest), next to the user's own
    const w = world(state, d);
    const mmr = {};
    let blocked3 = false;
    for (const mode of [2, 3]) {
      if (mates.length + 1 > mode) continue;
      const theirs = mates.map((m) => W.statsOf(w, "p" + m.id, mode)).map((x) => (x ? x.mmr : null));
      if (theirs.some((x) => x == null)) continue;
      const mine = userMmrIn(state, d, mode);
      mmr[mode] = { party: W.partyMmr([mine, ...theirs], champOf(mode)), me: mine, blocked: mode === 3 && theirs.length === 1 && W.rankGap(theirs[0], mine, 3) > W.PARTY.ranks3 };
    }
    blocked3 = !!(mmr[3] && mmr[3].blocked);
    return { mates, mmr, blocked3, size: mates.length + 1, g: pt.g || 0, w: pt.w || 0, l: pt.l || 0, since: pt.since, id: mates[0].id, name: mates.map((m) => m.name).join(" & "), club: mates.some((m) => m.club), chem: mates[0].chem, chem0: mates[0].chem0 };
  }

  function startParty(state, d, pid, how) {
    const u = userOf(state);
    const p = playerOf(state, pid);
    if (!u || !p || mateOf(d, pid)) return d.me.party;
    if (!d.me.party || !Array.isArray(d.me.party.mates)) d.me.party = { since: state.currentDate, g: 0, w: 0, l: 0, mates: [] };
    if (d.me.party.mates.length >= W.PARTY.maxMates) return d.me.party;
    const club = u.teamId != null && u.teamId >= 0 && p.teamId === u.teamId;
    if (d.me.invites.some(x => x.pid === pid && x.why === "quick" && x.until >= state.currentDate)) {
      ctx.career.relate(pid, u.id, Math.max(0, 30 - score(pid, u.id)), "ranked: new friend");
      ctx.career.relate(u.id, pid, Math.max(0, 20 - score(u.id, pid)), "ranked: new friend");
    }
    d.me.party.mates.push({ pid, joined: state.currentDate, g: 0, w: 0, l: 0, run: 0, chem0: chemOf(u.id, pid), club, how: how || "invite" });
    d.me.invites = d.me.invites.filter((x) => x.pid !== pid);
    if (!(d.me.pals || {})[pid]) ctx.career.remember({ type: "ranked:party-first", text: `${u.name} queued ranked with ${p.name} for the first time`, players: [u.id, p.id], data: { club, how: how || "invite" } });
    ctx.log.info(`ranked: ${p.name} joins the party (${how || "invite"}, ${d.me.party.mates.length + 1} players)`);
    return d.me.party;
  }

  /**
   * One mate's evening is over (why: "day" | "user" | "tired" | "done" | "tilt" | "match" | "gone"): the session
   * goes to the timeline, a good one may get a post by him, a close friend at another org speaks of the user there.
   */
  function closeMate(state, d, x, why) {
    const u = userOf(state);
    const p = playerOf(state, Number(x.pid));
    const g = x.g || 0;
    const out = { id: Number(x.pid), name: p ? p.name : "?", g, w: x.w || 0, l: x.l || 0, why, chem: u ? chemOf(u.id, Number(x.pid)) : 0, chem0: Number(x.chem0) || 0 };
    // a co-op friend: their hub hears that the party is over for them (unless they left it themselves)
    if (isCoop(p) && why !== "coop") safe("coop closed", () => CO().closed(state, [p.id], why === "day" ? "closed" : "kicked"));
    if (!u || !p || !g) return out;
    const pal = (d.me.pals[x.pid] = d.me.pals[x.pid] || { g: 0, w: 0, l: 0, first: x.joined || state.currentDate, last: state.currentDate, sessions: 0, best: 0 });
    pal.sessions = (pal.sessions || 0) + 1;
    pal.best = Math.max(pal.best || 0, out.w);
    // leaving him after one or two games on a loss: he notices (a small step; one evening never ends a friendship)
    if (why === "user" && g <= 2 && x.run > 0 && fxOn(state)) ctx.career.relate(p.id, u.id, -0.5, "ranked: left the party early");
    ctx.career.remember({ type: "ranked:party", text: `${u.name} and ${p.name} queued ranked together: ${out.w}-${out.l}`, players: [u.id, p.id], teams: p.teamId >= 0 ? [p.teamId] : [], data: { w: out.w, l: out.l, g, why, chem0: out.chem0, chem: out.chem, club: !!x.club } });
    // he left (tired, a match today, tilted ...): a notice; the day's end and the user's own leave need none
    if (isCoop(p)) return out;
    if (why !== "day" && why !== "user") note(state, d, "partyEnd", { pid: p.id, name: p.name, w: out.w, l: out.l, why });
    // a good evening: he may ask again the next day (on Y), see userDay
    if (why === "day" || why === "done") {
      if (out.w >= out.l && out.chem >= 20) d.me.again = { pid: p.id, date: x.joined || state.currentDate, mode: d.me.party && d.me.party.mode === 3 ? 3 : 2 };
    }
    if (!fxOn(state)) return out;
    // the mate posts about it (at most one ranked post a day), or the ranked account spots a known duo
    const good = out.w >= 4 && out.w > out.l;
    if (good && d.postDay !== state.currentDate && d.yDay !== state.currentDate) {
      const rand = ctx.career.rand(`ranked:party-post:${p.id}:${state.currentDate}`);
      if (rand() < 0.55) {
        d.postDay = state.currentDate;
        const mode = R.MODE_KEYS[(d.me.party && d.me.party.mode) || 2] || "2v2";
        const vars = { target: `@${handleOf(u.name)}`, w: out.w, l: out.l, mode };
        if ((p.followers || 0) >= 15000 || rand() < 0.5) {
          const list = X.T.partySession;
          const t = list[Math.floor(rand() * list.length) % list.length];
          proPost(state, p, both(t, vars), true, { family: "ranked", userWon: true });
        } else mediaPost(state, tx(X.T.duoSpotted, { name: u.name, mate: p.name, w: out.w, l: out.l, mode }), u.id);
      }
    }
    if (good && out.chem >= 50 && p.teamId >= 0 && p.teamId !== u.teamId) ctx.career.relate(`club:${p.teamId}`, u.id, 1.5, `ranked: ${p.name} speaks well of him`);
    return out;
  }
  const handleOf = (name) => (league("handleFor") || ((n) => String(n).toLowerCase().replace(/[^a-z0-9_]/g, "")))(name);

  /** one mate leaves the party; the last one out ends it */
  function dropMate(state, d, pid, why) {
    const x = mateOf(d, pid);
    if (!x) return null;
    const out = closeMate(state, d, x, why);
    d.me.party.mates = d.me.party.mates.filter((m) => m !== x);
    if (!d.me.party.mates.length) d.me.party = null;
    return out;
  }

  /** the whole party ends: every mate's evening is closed. -> { g, w, l, mates: [..], plus the first mate's numbers } */
  function endParty(state, d, why) {
    const pt = d.me.party;
    if (!pt) return null;
    const mates = (pt.mates || []).map((x) => closeMate(state, d, x, why));
    d.me.party = null;
    return { ...(mates[0] || {}), g: pt.g || 0, w: pt.w || 0, l: pt.l || 0, mates, why };
  }

  /** after a game with the party: the day's record, each mate's evening, tilt, maybe one of them leaves */
  function partyAfter(state, d, p, res, u) {
    const pt = d.me.party;
    const ids = (p.party || []).filter((id) => mateOf(d, id));
    if (!pt || !ids.length) return null;
    pt.g = (pt.g || 0) + 1;
    pt.mode = p.mode;
    if (res.won) pt.w = (pt.w || 0) + 1;
    else pt.l = (pt.l || 0) + 1;
    const out = [];
    let club = false;
    for (const pid of ids) {
      const x = mateOf(d, pid);
      x.g = (x.g || 0) + 1;
      if (res.won) {
        x.w = (x.w || 0) + 1;
        x.run = 0;
      } else {
        x.l = (x.l || 0) + 1;
        x.run = (x.run || 0) + 1;
      }
      if (x.club) club = true;
      const pal = (d.me.pals[pid] = d.me.pals[pid] || { g: 0, w: 0, l: 0, first: state.currentDate, last: state.currentDate, sessions: 0, best: 0 });
      pal.g++;
      if (res.won) pal.w++;
      else pal.l++;
      pal.last = state.currentDate;
      const mate = playerOf(state, pid);
      // a losing run gets to him: his head drops a little (he plays it in his form too: tiltForm at the next queue)
      if (mate && !res.won && x.run >= 2 && fxOn(state)) ctx.career.nudge(mate, { mind: -0.4 }, "ranked: tilted in a party");
      const info = { id: pid, name: mate ? mate.name : "?", g: x.g, w: x.w, l: x.l, run: x.run, tilt: W.tiltForm(x.run) < 0, chem: chemOf(u.id, pid), chem0: Number(x.chem0) || 0, left: null };
      if (setting("partyLeave", state) !== false && mate && !isCoop(mate)) {
        const c = ctx.career.peekCondition(mate);
        const rand = ctx.career.rand(`ranked:party-leave:${p.id}:${pid}:${state.currentDate}`);
        const why = W.partyLeaves({ n: x.g, run: x.run, him: score(mate.id, u.id), fatigue: c.fatigue, official: officialOf(state, mate) }, rand);
        if (why) {
          info.left = why;
          dropMate(state, d, pid, why);
        }
      }
      out.push(info);
    }
    if (club) d.me.week.club = (d.me.week.club || 0) + 1;
    W.pruneUser(d.me);
    return { ...out[0], mates: out, g: pt.g, w: pt.w, l: pt.l };
  }

  /** the user invites someone (q: { pid, mode }): he answers right away; a second mate makes a 3-stack (3v3) */
  function invite(state, q) {
    if (!isPlayer(state)) return X.ERR("career");
    if (setting("parties", state) === false) return X.ERR("partiesOff");
    const d = data(state);
    const w = world(state, d);
    if (!d.me.start) return X.ERR("start");
    if (d.pending) return X.ERR("queued");
    if (d.me.party && d.me.party.since !== state.currentDate) endParty(state, d, "day");
    if (partyIds(d).length >= W.PARTY.maxMates) return X.ERR("partyFull");
    const pid = Number(q && q.pid);
    // a co-op friend answers in their own hub (no dice, no daily count)
    if (isCoop(playerOf(state, pid))) return CO().invite(state, d, pid, q && q.mode);
    // the third of a 3-stack has to fit 3v3
    const mode = partyIds(d).length ? 3 : Number(q && q.mode) === 3 ? 3 : 2;
    const quick = d.me.invites.find(x => x.pid === pid && x.why === "quick" && x.until >= state.currentDate);
    if (quick && mode === 2 && w.pros[pid]) {
      startParty(state, d, pid, "invite");
      return { ok: true, yes: true, name: playerOf(state, pid).name, party: partyView(state, d) };
    }
    const c = partyCands(state, d, w, mode).find((x) => x.id === pid);
    if (!c) return X.ERR("stranger");
    if (c.status === "inParty") return X.ERR("inParty");
    const mate = playerOf(state, pid);
    // he asked first: a yes
    if (d.me.invites.some((x) => x.pid === pid)) {
      startParty(state, d, pid, "invite");
      return { ok: true, yes: true, name: mate.name, party: partyView(state, d) };
    }
    const asked = askedToday(state, d);
    if (asked.who.includes(pid)) return X.ERR("asked");
    if (asked.n >= asksPerDay(state)) return X.ERR("asks");
    asked.n++;
    const cond = ctx.career.peekCondition(mate);
    const rand = ctx.career.rand(`ranked:party:${state.currentDate}:${pid}:${asked.n}`);
    const a = W.partyAnswer({ him: c.him, club: c.club, follows: c.follows, fatigue: cond.fatigue, mind: cond.mind, gap: c.gap, official: c.official }, rand);
    if (!a.yes) {
      asked.who.push(pid);
      return { ok: true, yes: false, why: a.why, name: mate.name, left: Math.max(0, asksPerDay(state) - asked.n) };
    }
    startParty(state, d, pid, "asked");
    return { ok: true, yes: true, name: mate.name, party: partyView(state, d) };
  }

  /** the user leaves the party, or sends one mate off (q.pid) (not while a match of it is queued) */
  function leaveParty(state, q) {
    const d = data(state);
    if (!d.me.party) return { ok: true };
    if (d.pending && d.pending.party != null) return X.ERR("queued");
    if (q && q.pid != null && mateOf(d, q.pid)) return { ok: true, ended: dropMate(state, d, Number(q.pid), "user") };
    return { ok: true, ended: endParty(state, d, "user") };
  }

  /** solo queue: a partner or friend near the user's MMR, by the chance his chemistry gives (world.palChance) */
  function palInQueue(state, d, w, mode, mmr, rand) {
    const u = userOf(state);
    if (!u) return null;
    const ids = new Set(Object.keys(d.me.pals || {}).map(Number));
    for (const r of ctx.career.relations({ to: u.id })) if (/^\d+$/.test(r.from) && r.score >= 20) ids.add(Number(r.from));
    let best = null;
    for (const id of ids) {
      const p = playerOf(state, id);
      if (!isPro(state, p) || !w.pros[id] || isCoop(p) || isOut(state, p)) continue;
      const s = W.statsOf(w, "p" + id, mode);
      if (!s || Math.abs(s.mmr - mmr) > 200) continue;
      const c = W.palChance(chemOf(u.id, id));
      if (c && (!best || c > best.c)) best = { c, e: { key: "p" + id, kind: "p", id, mmr: s.mmr } };
    }
    if (!best || rand() >= best.c) return null;
    return best.e;
  }

  /**
   * A known duo or trio on the other side now and then: pros of one club (team-mates queue together) or two pros
   * who are friends, all near the user's MMR. The same group not again within three days.
   * -> { kind: "club"|"friends", club, list: [entry] } | null
   */
  const GROUP_CHANCE = 0.12;
  function knownGroup(state, d, w, mode, mmr, mates, rand) {
    if (mode < 2 || rand() >= GROUP_CHANCE) return null;
    const u = userOf(state);
    const skip = new Set([u ? u.id : -1, ...(mates || []).map((e) => e.id), ...partyIds(d)]);
    if (!d.groupSeen || typeof d.groupSeen !== "object") d.groupSeen = {};
    const near = (id) => {
      const p = playerOf(state, id);
      if (skip.has(id) || !isPro(state, p) || !w.pros[id] || isCoop(p) || isOut(state, p)) return null;
      const s = W.statsOf(w, "p" + id, mode);
      return s && Math.abs(s.mmr - mmr) <= 250 ? { key: "p" + id, kind: "p", id, mmr: s.mmr } : null;
    };
    const groups = [];
    for (const t of state.teams) {
      if (!t || t.national || t.duelSide || !Array.isArray(t.playerIds)) continue;
      const list = t.playerIds.map(near).filter(Boolean).sort((a, b) => Math.abs(a.mmr - mmr) - Math.abs(b.mmr - mmr)).slice(0, mode);
      if (list.length === mode) groups.push({ kind: "club", club: t.id, key: `c${t.id}`, list });
    }
    if (mode === 2) {
      for (const r of ctx.career.relations()) {
        if (!/^\d+$/.test(r.from) || !/^\d+$/.test(r.to) || r.score < 40 || score(Number(r.to), Number(r.from)) < 40) continue;
        const a = near(Number(r.from));
        const b = near(Number(r.to));
        if (a && b && a.id < b.id && (playerOf(state, a.id) || {}).teamId !== (playerOf(state, b.id) || {}).teamId) groups.push({ kind: "friends", club: null, key: `f${a.id}-${b.id}`, list: [a, b] });
      }
    }
    const fresh = groups.filter((g) => !d.groupSeen[g.key] || W.daysBetween(d.groupSeen[g.key], state.currentDate) >= 3).filter((g) => Math.abs(R.avg(g.list.map((e) => e.mmr)) - mmr) <= 150);
    if (!fresh.length) return null;
    const g = fresh[Math.floor(rand() * fresh.length) % fresh.length];
    d.groupSeen[g.key] = state.currentDate;
    const keys = Object.keys(d.groupSeen);
    if (keys.length > 60) for (const k of keys.slice(0, keys.length - 60)) delete d.groupSeen[k];
    return g;
  }

  // ------------------------------------------------------------------ the coach: warm-up, line-up, feedback by mail
  //
  // What ranked does to the coach's view shows up in the inbox, so a player who never read about it knows why:
  // a warm-up game before an official match (one is enough), too much ranked on a match day, the week's verdict,
  // and a line-up that puts two players with chemistry together.

  const COACH_GAP = 7; // the same kind of coach mail at most once a week (the first one always, with the reason)
  function coachMail(state, d, kind, vars, force) {
    const u = userOf(state);
    if (!u || setting("coachMails", state) === false) return false;
    if (!d.coachMails || typeof d.coachMails !== "object") d.coachMails = {};
    const last = d.coachMails[kind];
    if (!force && last && W.daysBetween(last, state.currentDate) < COACH_GAP) return false;
    const first = !last;
    d.coachMails[kind] = state.currentDate;
    const t = X.COACH[kind];
    if (!t) return false;
    const club = teamOf(state, u.teamId);
    const all = { club: club ? club.name : "", name: u.name, ...(vars || {}) };
    const body = tx(t.body, all) + (first && t.why ? `\n\n${tx(t.why, all)}` : "");
    ctx.career.mail({ title: tx(t.title, all), body }, state);
    return true;
  }

  /** the user's ranked on a match day (before the official match): a warm-up game or too much grind */
  function matchDay(state, d, u) {
    const m = d.me;
    if (!officialToday(state) || u.teamId == null || u.teamId < 0) return null;
    const n = m.today.games;
    if (n <= 1 && !m.today.warm) {
      m.today.warm = true;
      d.me.warmDay = state.currentDate;
      ctx.career.relate(`coach:${u.teamId}`, u.id, 1, "ranked: warmed up before the match");
      coachMail(state, d, "warm");
      return "warm";
    }
    if (n >= 4 && !m.today.coachSaw) {
      m.today.coachSaw = true;
      ctx.career.relate(`coach:${u.teamId}`, u.id, -1, "ranked: grinding on a match day");
      coachMail(state, d, "grind", { n }, true);
      return "grind";
    }
    return null;
  }
  // a warm-up gives the user a small edge in today's official match; grinding on the day takes it away
  ctx.career.modify(
    "rating",
    (p, state) => {
      if (!p || !on(state) || !isPlayer(state) || p.id !== state.userPlayerId || !fxOn(state)) return 0;
      const d = data(state);
      if (d.me.warmDay !== state.currentDate || (d.me.today && d.me.today.date === state.currentDate && d.me.today.coachSaw)) return 0;
      return effects(state) === "light" ? 0.25 : 0.5;
    },
    "ranked warm-up"
  );

  /**
   * The line-up of the user's club for its own matches: when a player on the bench has much better chemistry with
   * the user than one who would start, and is about as good, the coach puts the two together (decided once per
   * match, a mail says why the first time for a pair each season). Never the user himself, never in events.
   */
  function lineupFor(state, fx, ids) {
    if (!Array.isArray(ids) || !fx || typeof fx !== "object" || fx.rlcRanked || fx.rlcEvent || fx.rlcShow || fx.kickoff) return ids;
    if (!on(state) || !isPlayer(state) || setting("lineupChem", state) === false || !fxOn(state)) return ids;
    const u = userOf(state);
    if (!u || !ids.includes(u.id) || (fx.homeId !== u.teamId && fx.awayId !== u.teamId)) return ids;
    const d = data(state);
    if (!d.lineups || typeof d.lineups !== "object") d.lineups = {};
    const key = String(fx.id);
    if (!(key in d.lineups)) {
      d.lineups[key] = null;
      const team = teamOf(state, u.teamId);
      const ok = (p) => isPro(state, p) && p.teamId === u.teamId && !(p.absence && p.absence.until >= state.currentDate) && !p.refusing;
      const bench = (team ? team.playerIds : []).filter((id) => !ids.includes(id)).map((id) => playerOf(state, id)).filter(ok);
      let best = null;
      for (const id of ids) {
        if (id === u.id) continue;
        const out = playerOf(state, id);
        if (!out) continue;
        const cOut = chemOf(u.id, id);
        for (const b of bench) {
          const cIn = chemOf(u.id, b.id);
          const gain = cIn - cOut;
          if (cIn >= 40 && gain >= 25 && (Number(b.rating) || 0) >= (Number(out.rating) || 0) - 2 && (!best || gain > best.gain)) best = { out: id, in: b.id, gain, chem: cIn };
        }
      }
      if (best) {
        d.lineups[key] = [best.out, best.in];
        const pin = playerOf(state, best.in);
        const pout = playerOf(state, best.out);
        ctx.career.remember({ type: "ranked:lineup", text: `the coach started ${pin.name} next to ${u.name} (chemistry)`, players: [u.id, pin.id, pout.id], teams: [u.teamId], data: { fixture: fx.id, in: pin.id, out: pout.id, chem: Math.round(best.chem) } });
        if (!d.lineupPairs || typeof d.lineupPairs !== "object") d.lineupPairs = {};
        const pair = `${pin.id}:${state.season}`;
        if (!d.lineupPairs[pair]) {
          d.lineupPairs[pair] = state.currentDate;
          coachMail(state, d, "lineup", { mate: pin.name, out: pout.name, chem: Math.round(best.chem) }, true);
        }
        ctx.log.info(`ranked: line-up of fixture ${fx.id}: ${pin.name} starts for ${pout.name} (chemistry ${Math.round(best.chem)} with the user)`);
      }
      const keys = Object.keys(d.lineups);
      if (keys.length > 12) for (const k of keys.slice(0, keys.length - 12)) delete d.lineups[k];
    }
    const sw = d.lineups[key];
    return sw ? ids.map((id) => (id === sw[0] ? sw[1] : id)) : ids;
  }
  if (ctx.hooks.has("league:lineupFor"))
    ctx.hooks.around("league:lineupFor", (next, state, team, f, ...rest) => {
      const ids = next(state, team, f, ...rest);
      const u = isCareer(state) ? userOf(state) : null;
      return u && team && team.id === u.teamId ? safe("line-up", () => lineupFor(state, f, ids), ids) : ids;
    });
  if (ctx.hooks.has("league:sideLineup"))
    ctx.hooks.around("league:sideLineup", (next, state, f, ...rest) => {
      const ids = next(state, f, ...rest);
      return isCareer(state) ? safe("line-up", () => lineupFor(state, f, ids), ids) : ids;
    });

  const SKIP_PRIORITY = 5000; // outermost: above every plugin's own hooks on these game parts

  // A match with line-ups of its own (ranked, 6Mans, Road to Pro cups, showmatches: { kickoff, lineups: { teamId: [ids] } })
  // is played by exactly those players. RL Career Hub reads them since 0.2.0-beta.38; an older one put the user's club
  // mates (and the other club) on the pitch instead, and they wrote their quick chat in a ranked 3v3 while our
  // scoreboard named the real opponents (Sai6ix). Innermost: only the game's own answer is replaced.
  const ownLineup = (/** @type {any} */ f, /** @type {any} */ teamId) => {
    const ids = f && typeof f === "object" && f.kickoff && f.lineups && teamId != null ? f.lineups[teamId] : null;
    return Array.isArray(ids) && ids.length ? ids.slice() : null;
  };
  const innermost = { anyCareer: true, priority: -SKIP_PRIORITY };
  if (ctx.hooks.has("league:lineupFor"))
    ctx.hooks.around("league:lineupFor", (next, state, team, f, ...rest) => ownLineup(f, team && team.id) || next(state, team, f, ...rest), innermost);
  if (ctx.hooks.has("league:sideLineup"))
    ctx.hooks.around("league:sideLineup", (next, state, f, ...rest) => {
      if (!f || !f.kickoff || !f.lineups) return next(state, f, ...rest);
      const side = league("userSideId");
      return ownLineup(f, side ? safe("userSideId", () => side(state, f), null) : state && state.userTeamId) || next(state, f, ...rest);
    }, innermost);

  // ------------------------------------------------------------------ scrims: a friend's club against yours
  //
  // A close friend at another org (often a party partner) proposes a scrim on Y: his club against the user's, a
  // Bo1, Bo3 or Bo5, 3v3 (a "2s scrim" now and then), on the next day neither club has an official match. The user
  // can ask too, from the friend's profile. A scrim is practice: no MMR, no stats, no standings (it is played as a
  // fixture of ours, the same isolation as ranked). It builds chemistry with the team-mates who play it, the
  // friend's view and his club's view of the user's club, and the coach counts it as preparation.

  const scrimsOf = (d) => {
    if (!d.scrims || typeof d.scrims !== "object") d.scrims = { offers: [], next: null, log: [], seq: 0 };
    if (!Array.isArray(d.scrims.offers)) d.scrims.offers = [];
    if (!Array.isArray(d.scrims.log)) d.scrims.log = [];
    return d.scrims;
  };
  const scrimsOn = (state) => isPlayer(state) && setting("scrims", state) !== false;
  /** an official match of this club on a day (not ours, not played) */
  const clubBusy = (state, teamId, date) => (state.fixtures || []).some((f) => f && !f.played && !f.rlcRanked && f.date === date && (f.homeId === teamId || f.awayId === teamId));
  /** the next day (1..4 days ahead) without an official match of either club */
  function scrimDay(state, a, b) {
    for (let k = 1; k <= 4; k++) {
      const day = W.addDays(state.currentDate, k);
      if (!clubBusy(state, a, day) && !clubBusy(state, b, day)) return day;
    }
    return null;
  }
  /** a club's players for a scrim: the friend (or the user) first, then by chemistry with him and rating */
  function scrimSide(state, teamId, first, size, chemWith) {
    const t = teamOf(state, teamId);
    if (!t) return [];
    const ok = (p) => p && !p.retired && !(p.absence && p.absence.until >= state.currentDate);
    const rest = t.playerIds
      .map((id) => playerOf(state, id))
      .filter((p) => ok(p) && p.id !== first)
      .sort((a, b) => (chemWith ? chemOf(chemWith, b.id) / 10 : 0) + (Number(b.rating) || 0) - ((chemWith ? chemOf(chemWith, a.id) / 10 : 0) + (Number(a.rating) || 0)));
    return [first, ...rest.slice(0, size - 1).map((p) => p.id)];
  }
  /** who may ask for (or be asked to) a scrim: a friend at another org with a club that can field the mode */
  function scrimFriend(state, u, p, mode) {
    if (!u || !isPro(state, p) || p.teamId == null || p.teamId < 0 || p.teamId === u.teamId || u.teamId == null || u.teamId < 0) return false;
    const t = teamOf(state, p.teamId);
    const mine = teamOf(state, u.teamId);
    return !!t && !!mine && !t.national && !t.duelSide && t.playerIds.length >= mode && mine.playerIds.length >= mode;
  }
  function scrimView(state, s) {
    if (!s) return null;
    const p = playerOf(state, s.from);
    const t = teamOf(state, s.club);
    return { id: s.id, from: s.from, name: p ? p.name : "?", club: t ? t.name : "?", clubTag: t ? t.abbrev || t.name : "?", mode: s.mode, bestOf: s.bestOf, date: s.date, until: s.until || null, mine: !!s.mine, today: s.date === state.currentDate };
  }

  /** the scrims' day: offers run out, a missed scrim costs, a friend may propose one (on Y) */
  function scrimsDay(state, d) {
    const u = userOf(state);
    const sc = scrimsOf(d);
    const today = state.currentDate;
    sc.offers = sc.offers.filter((o) => o.until >= today);
    if (sc.next && sc.next.date < today) {
      const p = playerOf(state, sc.next.from);
      if (p && u) {
        ctx.career.relate(p.id, u.id, -1.5, "ranked: missed our scrim");
        if (u.teamId >= 0) ctx.career.relate(`club:${sc.next.club}`, `club:${u.teamId}`, -1, "ranked: a scrim that did not happen");
        ctx.career.mail({ title: tx(X.T.scrimMissedTitle, { name: p.name }), body: tx(X.T.scrimMissedBody, { name: p.name, club: (teamOf(state, sc.next.club) || {}).name || "" }) }, state);
      }
      sc.next = null;
    }
    if (!u || !scrimsOn(state) || !fxOn(state) || sc.next || sc.offers.length) return;
    const rand = ctx.career.rand(`ranked:scrim:${today}:${u.id}`);
    // friends at other orgs; a partner of the last days asks much more often
    const cands = ctx.career
      .relations({ to: u.id })
      .filter((r) => /^\d+$/.test(r.from))
      .map((r) => playerOf(state, Number(r.from)))
      .filter((p) => scrimFriend(state, u, p, 3) && (chemOf(u.id, p.id) >= 40 || score(p.id, u.id) >= 45));
    if (!cands.length) return;
    const recent = cands.filter((p) => d.me.pals[p.id] && W.daysBetween(d.me.pals[p.id].last, today) <= 3);
    const pool = recent.length ? recent : cands;
    if (rand() >= (recent.length ? 0.25 : 0.05)) return;
    const p = pool[Math.floor(rand() * pool.length) % pool.length];
    const day = scrimDay(state, p.teamId, u.teamId);
    if (!day) return;
    const f = W.scrimFormat(rand, true);
    const o = { id: ++sc.seq, from: p.id, club: p.teamId, mode: f.mode, bestOf: f.bestOf, date: day, until: W.addDays(day, -1) < today ? today : W.addDays(day, -1), at: today };
    sc.offers.push(o);
    note(state, d, "scrim", { pid: p.id, name: p.name, club: (teamOf(state, p.teamId) || {}).name || "", mode: o.mode, bestOf: o.bestOf, date: day });
    const list = X.T.scrimAsk;
    const t = list[Math.floor(rand() * list.length) % list.length];
    const vars = { target: `@${handleOf(u.name)}`, bo: `Bo${o.bestOf}`, mode: R.MODE_KEYS[o.mode] };
    safe("scrim post", () => proPost(state, p, both(t, vars), true, { family: "ranked", scrim: true }));
    ctx.log.info(`ranked: ${p.name} proposes a scrim (${R.MODE_KEYS[o.mode]} Bo${o.bestOf}) on ${day}`);
  }

  /** the user answers an offer (q: { id, yes }) */
  function scrimAnswer(state, q) {
    if (!scrimsOn(state)) return X.ERR("scrimsOff");
    const d = data(state);
    const sc = scrimsOf(d);
    const u = userOf(state);
    const o = sc.offers.find((x) => x.id === Number(q && q.id));
    if (!o || !u) return X.ERR("scrimGone");
    sc.offers = sc.offers.filter((x) => x !== o);
    const p = playerOf(state, o.from);
    if (!(q && q.yes)) {
      if (p) ctx.career.relate(p.id, u.id, -0.3, "ranked: no time for a scrim");
      return { ok: true, yes: false };
    }
    if (sc.next) return X.ERR("scrimBusy");
    sc.next = { ...o };
    if (p) ctx.career.relate(p.id, u.id, 0.5, "ranked: up for a scrim");
    return { ok: true, yes: true, scrim: scrimView(state, sc.next) };
  }

  /** the user asks a friend at another org (q: { pid, mode, bestOf }): he answers right away */
  function scrimAsk(state, q) {
    if (!scrimsOn(state)) return X.ERR("scrimsOff");
    const d = data(state);
    const sc = scrimsOf(d);
    const u = userOf(state);
    const p = playerOf(state, Number(q && q.pid));
    const mode = Number(q && q.mode) === 2 ? 2 : 3;
    const bestOf = [1, 3, 5].includes(Number(q && q.bestOf)) ? Number(q.bestOf) : 3;
    if (!u || u.teamId == null || u.teamId < 0) return X.ERR("noClub");
    if (!scrimFriend(state, u, p, mode)) return X.ERR("scrimWho");
    if (sc.next) return X.ERR("scrimBusy");
    const day = scrimDay(state, p.teamId, u.teamId);
    if (!day) return X.ERR("scrimNoDay");
    if (!sc.asked || sc.asked.date !== state.currentDate) sc.asked = { date: state.currentDate, who: [] };
    if (sc.asked.who.includes(p.id)) return X.ERR("asked");
    sc.asked.who.push(p.id);
    const rand = ctx.career.rand(`ranked:scrim-ask:${state.currentDate}:${p.id}`);
    const him = score(p.id, u.id);
    const chance = R.clamp(0.25 + him / 120 + (bestOf === 5 ? -0.1 : 0), 0.05, 0.9);
    if (rand() >= chance) return { ok: true, yes: false, name: p.name, why: him < 20 ? "rel" : "busy" };
    sc.next = { id: ++sc.seq, from: p.id, club: p.teamId, mode, bestOf, date: day, at: state.currentDate, mine: true };
    ctx.career.relate(p.id, u.id, 0.5, "ranked: asked for a scrim");
    return { ok: true, yes: true, name: p.name, scrim: scrimView(state, sc.next) };
  }

  /** the scrim of today, played: how "sim" (our series model) or "rl" (a series in Rocket League) */
  function scrimPlay(state, q) {
    if (!scrimsOn(state)) return X.ERR("scrimsOff");
    const d = data(state);
    const sc = scrimsOf(d);
    const s = sc.next;
    const u = userOf(state);
    if (!s || !u) return X.ERR("scrimGone");
    if (s.date !== state.currentDate) return X.ERR("scrimNotToday");
    if (ctx.game.matchRunning()) return X.ERR("match");
    if (d.pending) return X.ERR("queued");
    if (officialToday(state)) return X.ERR("scrimMatchDay");
    const mine = scrimSide(state, u.teamId, u.id, s.mode, u.id);
    const theirs = scrimSide(state, s.club, s.from, s.mode, s.from);
    if (mine.length < s.mode || theirs.length < s.mode) return X.ERR("scrimShort");
    if (q && q.how === "rl") return scrimReal(state, d, s, mine, theirs);
    const skillOf = (id) => {
      const p = playerOf(state, id);
      if (!p) return 0;
      const base = id === u.id ? userSkill(state, u, s.mode) : W.toWorld(world(state, d), s.mode, R.skillOfRating(effRating(p), s.mode));
      return W.fromWorld(world(state, d), s.mode, base) + (id !== u.id && mine.includes(id) ? W.chemForm(chemOf(u.id, id)) * R.perPoint(s.mode) : 0);
    };
    const rand = ctx.career.rand(`ranked:scrim-sim:${s.id}:${state.currentDate}`);
    const r = W.simulateSeries(R.avg(mine.map(skillOf)), R.avg(theirs.map(skillOf)), s.mode, s.bestOf, rand);
    return scrimDone(state, d, s, { won: r.won, score: r.score, games: r.games, how: "sim", mine, theirs });
  }

  /** the scrim in Rocket League: a series of our own fixture (kickoff, team size, line-ups), isolated like ranked */
  function scrimReal(state, d, s, mine, theirs) {
    const st = rlStatus(state, s.mode);
    if (!st.ok) return X.ERR(st.why);
    const play = mainFn("playMatch");
    const fid = state.nextId++;
    const fx = {
      id: fid,
      kickoff: true,
      teamSize: s.mode,
      lineups: { [state.userTeamId]: mine, [s.club]: theirs },
      homeId: state.userTeamId,
      awayId: s.club,
      date: state.currentDate,
      played: false,
      overtime: false,
      userPlayed: false,
      bestOf: s.bestOf,
      games: [],
      homeWins: 0,
      awayWins: 0,
      homeGoals: 0,
      awayGoals: 0,
      scorerIds: [],
      assistIds: [],
      stage: "scrim",
      mode: "ranked",
      round: 0,
      botShift: { mine: 0, opp: 0 },
      rlcRanked: { id: `scrim${s.id}`, scrim: s.id, mode: s.mode, ghosts: [], bots: {}, done: false },
    };
    state.fixtures.push(fx);
    if (!installLive()) {
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      return X.ERR("game");
    }
    s.fixtureId = fid;
    safe("hold kickoff", () => sendHold(state, d, fx));
    try {
      const r = play(fid, false);
      if (r && typeof r.then === "function") r.catch((e) => ctx.log.warn("playMatch: " + (e && e.message)));
    } catch (e) {
      ctx.log.error("playMatch failed:", e);
      s.fixtureId = null;
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      return X.ERR("game");
    }
    ctx.log.info(`scrim in Rocket League: fixture ${fid} (${R.MODE_KEYS[s.mode]} Bo${s.bestOf})`);
    return { ok: true, started: true, fixtureId: fid };
  }
  /** our scrim fixture is through in Rocket League: its series counts */
  function finishScrim(state, fx) {
    const d = data(state);
    const s = scrimsOf(d).next;
    fx.rlcRanked.done = true;
    if (!s || s.id !== fx.rlcRanked.scrim) return;
    const games = (fx.games || []).map((g) => [Number(g.homeGoals) || 0, Number(g.awayGoals) || 0, !!g.overtime]);
    const w = Number(fx.homeWins) || 0;
    const l = Number(fx.awayWins) || 0;
    const r = scrimDone(state, d, s, { won: w > l, score: [w, l], games, how: "rl", mine: fx.lineups[fx.homeId] || [], theirs: fx.lineups[fx.awayId] || [] });
    clearForfeit(d, "scrim over");
    ctx.ui.push("scrim", r);
    const later = typeof queueMicrotask === "function" ? queueMicrotask : (f) => Promise.resolve().then(f);
    later(() => safe("purge", () => {
      const st = ctx.game.state();
      if (st === state && st.pendingMatch !== fx.id && purge(st, data(st))) saveQuietly();
    }));
  }

  /** a scrim is over: relations, the coach, the timeline, a post */
  function scrimDone(state, d, s, res) {
    const sc = scrimsOf(d);
    const u = userOf(state);
    const p = playerOf(state, s.from);
    const club = teamOf(state, s.club);
    const won = !!res.won;
    const close = Math.abs(res.score[0] - res.score[1]) <= 1;
    sc.next = null;
    const entry = { id: s.id, d: state.currentDate, from: s.from, name: p ? p.name : "?", club: club ? club.name : "?", mode: s.mode, bestOf: s.bestOf, won, score: res.score, games: res.games, how: res.how, mates: res.mine.filter((id) => id !== u.id).map((id) => (playerOf(state, id) || {}).name || "?") };
    sc.log.unshift(entry);
    if (sc.log.length > 10) sc.log.length = 10;
    const fx = { chem: [], fatigue: 0 };
    if (fxOn(state) && u) {
      // the team-mates who played it: chemistry, a little less than a ranked game each
      for (const id of res.mine) {
        if (id === u.id) continue;
        const r = W.mateRelation(won, close);
        ctx.career.relate(id, u.id, Math.round(r.toUser * 0.8 * 10) / 10, won ? "ranked: won a scrim together" : "ranked: lost a scrim together");
        ctx.career.relate(u.id, id, Math.round(r.toMate * 0.8 * 10) / 10, won ? "ranked: won a scrim together" : "ranked: lost a scrim together");
        fx.chem.push({ id, name: (playerOf(state, id) || {}).name || "?", chem: chemOf(u.id, id) });
      }
      if (p) ctx.career.relate(p.id, u.id, close ? 1.5 : 1, "ranked: a good scrim");
      if (u.teamId >= 0 && club) {
        ctx.career.relate(`club:${club.id}`, `club:${u.teamId}`, 1, `ranked: a scrim with ${p ? p.name : "?"}`);
        ctx.career.relate(`coach:${u.teamId}`, u.id, 1, "ranked: a scrim as preparation");
        coachMail(state, d, "scrim", { club: club.name, w: res.score[0], l: res.score[1] });
      }
      fx.fatigue = Math.round(0.5 * res.games.length * 10) / 10;
      ctx.career.nudge(u, { fatigue: fx.fatigue, mind: won ? 0.4 : -0.2 }, won ? "scrim won" : "scrim lost");
      // the friend may post about it
      const rand = ctx.career.rand(`ranked:scrim-post:${s.id}:${state.currentDate}`);
      if (p && d.postDay !== state.currentDate && rand() < 0.5) {
        d.postDay = state.currentDate;
        const list = won ? X.T.scrimPostLost : X.T.scrimPostWon;
        const t = list[Math.floor(rand() * list.length) % list.length];
        const vars = { target: `@${handleOf(u.name)}`, score: `${Math.max(...res.score)}-${Math.min(...res.score)}`, bo: `Bo${s.bestOf}` };
        safe("scrim post", () => proPost(state, p, both(t, vars), true, { family: "ranked", userWon: won }));
      }
    }
    ctx.career.remember({ type: "ranked:scrim", text: `${u ? u.name : "?"}'s team ${won ? "won" : "lost"} a scrim against ${club ? club.name : "?"} ${res.score[0]}-${res.score[1]}`, players: [u ? u.id : null, p ? p.id : null, ...res.mine].filter((x) => x != null), teams: [u ? u.teamId : null, s.club].filter((x) => x != null && x >= 0), data: { id: s.id, won, score: res.score, bestOf: s.bestOf, mode: s.mode, how: res.how } });
    ctx.log.info(`scrim vs ${club ? club.name : "?"}: ${res.score[0]}-${res.score[1]} (${res.how})`);
    return { ok: true, ...entry, effects: fx };
  }

  /**
   * Recommend a party partner to the user's club (q: { pid }): a free agent the user played enough with and gets on
   * with. The club looks at its roster and his level and decides; a yes signs him (the game's own transfer), a no
   * still counts for something with him. Once a season per player.
   */
  function recommend(state, q) {
    if (!isPlayer(state)) return X.ERR("career");
    const d = data(state);
    const u = userOf(state);
    const club = u ? teamOf(state, u.teamId) : null;
    if (!club) return X.ERR("noClub");
    const p = playerOf(state, Number(q && q.pid));
    if (!isPro(state, p)) return X.ERR("player");
    const can = canRecommend(state, d, u, p);
    if (!can.ok) return X.ERR(can.why);
    d.me.recs[p.id] = state.season == null ? 1 : state.season;
    const pal = d.me.pals[p.id];
    const vars = { name: p.name, club: club.name, w: pal.w, l: pal.l };
    const ratings = club.playerIds.map((id) => playerOf(state, id)).filter((x) => x && !x.retired).map((x) => Number(x.rating) || 0).sort((a, b) => b - a);
    const bar = ratings.slice(0, 3).pop() || 0;
    const room = club.playerIds.length < rosterMax();
    const rating = Number(p.rating) || 60;
    const rand = ctx.career.rand(`ranked:rec:${p.id}:${state.currentDate}`);
    const chance = R.clamp(0.4 + (rating - bar) * 0.06 + chemOf(u.id, p.id) / 250, 0.05, 0.9);
    if (!room || rand() >= chance) {
      ctx.career.relate(p.id, u.id, 1, "ranked: he recommended me to his club");
      ctx.career.mail({ title: tx(X.T.recNoTitle, vars), body: tx(room ? X.T.recNoLevel : X.T.recNoRoom, vars) }, state);
      ctx.career.remember({ type: "ranked:recommend", text: `${u.name} recommended ${p.name} to ${club.name}: not now`, players: [u.id, p.id], teams: [club.id], data: { yes: false, room } });
      return { ok: true, yes: false, why: room ? "level" : "room", name: p.name, club: club.name };
    }
    if (!sign(state, p, club, rand, "trial")) return X.ERR("game");
    ctx.career.relate(p.id, u.id, 5, "ranked: he got me a contract");
    ctx.career.relate(`coach:${club.id}`, u.id, 1, "ranked: found a player for the club");
    ctx.career.mail({ title: tx(X.T.recYesTitle, vars), body: tx(X.T.recYesBody, vars) }, state);
    ctx.career.news({ headline: tx(X.T.recYesTitle, vars), body: tx(X.T.recNews, vars), category: "transfer", teamId: club.id, playerId: p.id }, state);
    ctx.career.remember({ type: "ranked:recommend", text: `${club.name} signed ${p.name} on ${u.name}'s word`, players: [u.id, p.id], teams: [club.id], data: { yes: true, w: pal.w, l: pal.l } });
    note(state, d, "signed", { pid: p.id, name: p.name, club: club.name, mine: true });
    return { ok: true, yes: true, name: p.name, club: club.name };
  }
  /** may the user recommend this player to his club? { ok, why } */
  function canRecommend(state, d, u, p) {
    if (!u || !p || u.teamId == null || u.teamId < 0) return { ok: false, why: "noClub" };
    if (p.teamId !== -1) return { ok: false, why: "notFa" };
    const pal = (d.me.pals || {})[p.id];
    if (!pal || pal.g < 8) return { ok: false, why: "fewGames" };
    if (chemOf(u.id, p.id) < 35) return { ok: false, why: "lowChem" };
    if (d.me.recs[p.id] === (state.season == null ? 1 : state.season)) return { ok: false, why: "recDone" };
    return { ok: true };
  }

  /** first GC, first SSL, Top 100, Top 10, #1 (once per season per mode, the ranks once ever) */
  function milestonesAfter(state, d, w, mode, out, posBefore, posAfter, fx) {
    const u = userOf(state);
    const m = d.me;
    const got = [];
    const season = seasonOf(state, d, w).n; // the ranked season
    const flag = (k) => {
      if (m.flags[k]) return false;
      m.flags[k] = state.currentDate;
      return true;
    };
    for (const [tier, key] of [[R.CHAMP1, "champion"], [R.GC1, "gc"], [R.SSL, "ssl"]]) {
      if (out.rankAfter.i >= tier && flag(`tier:${key}:${mode}`)) got.push({ kind: "tier", tier: key, mode });
    }
    const ft = W.fameTier(posAfter);
    const fb = W.fameTier(posBefore);
    if (ft > fb || (ft && !posBefore)) {
      for (let t = 1; t <= ft; t++) {
        const k = ["", "top1000", "top100", "top10", "no1"][t];
        if (flag(`${k}:${mode}:${season}`)) got.push({ kind: k, mode, pos: posAfter, tier: t });
      }
    }
    if (!got.length) return got;
    const top = got.reduce((a, b) => ((b.tier || 0) > (a.tier || 0) && b.kind !== "tier" ? b : a), got[0]);
    const vars = { name: u.name, mode: R.MODE_KEYS[mode], pos: posAfter ? posAfter.toLocaleString("en-US") : "?", rank: R.rankName(R.TIERS[out.rankAfter.i], lang()) };
    for (const g of got) {
      ctx.career.remember({ type: `ranked:${g.kind}`, text: `${u.name}: ${g.kind === "tier" ? g.tier.toUpperCase() : g.kind} in ${R.MODE_KEYS[mode]}`, players: [u.id], data: { mode, pos: posAfter, tier: g.tier, season } });
    }
    if (fxOn(state)) {
      const tier = Math.max(...got.map((g) => (g.kind === "tier" ? (g.tier === "ssl" ? 2 : 1) : g.tier || 0)));
      const f = W.milestoneFame(tier, effects(state));
      fx.followers += followers(state, u, f.reach, `mile:${mode}:${top.kind}`);
      if (f.fans) {
        fx.fans += f.fans;
        ctx.career.relate("fans", u.id, f.fans, `ranked: ${top.kind} in ${R.MODE_KEYS[mode]}`);
      }
      const posKinds = got.filter((g) => g.kind !== "tier");
      const best = posKinds.length ? posKinds[posKinds.length - 1] : null;
      if (best && best.tier >= 2) {
        mediaPost(state, tx(X.T[`post_${best.kind}`], vars), u.id);
        if (best.tier >= 3)
          ctx.career.news({ headline: tx(X.T[`news_${best.kind}`], vars), body: tx(X.T.newsBody, vars), category: "player", playerId: u.id }, state);
        if (mode >= 2 || best.tier >= 3) agencyInterest(state, d, u, best, vars);
      } else if (got.some((g) => g.kind === "tier" && g.tier !== "champion")) {
        const g = got.find((x) => x.kind === "tier" && x.tier !== "champion");
        mediaPost(state, tx(g.tier === "ssl" ? X.T.post_ssl : X.T.post_gc, vars), u.id);
      }
    }
    note(state, d, "milestone", { items: got, mode, pos: posAfter });
    return got;
  }

  /** the user's agent hears from orgs after a big ranked milestone (player career) */
  function agencyInterest(state, d, u, best, vars) {
    const region = regionOf(state, u);
    const mine = teamOf(state, u.teamId);
    const rand = ctx.career.rand(`ranked:agency:${best.kind}:${best.mode}:${state.season}`);
    const clubs = state.teams.filter((t) => t && !t.national && !t.duelSide && t.id !== u.teamId && t.region === region && Array.isArray(t.playerIds));
    const strong = clubs
      .map((t) => ({ t, s: t.playerIds.map((id) => playerOf(state, id)).filter(Boolean).reduce((a, p) => a + (Number(p.rating) || 0), 0) / Math.max(1, t.playerIds.length) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, 8);
    const picked = [];
    while (strong.length && picked.length < (best.tier >= 3 ? 3 : 2)) picked.push(strong.splice(Math.floor(rand() * strong.length) % strong.length, 1)[0].t);
    if (!picked.length) return;
    for (const t of picked) ctx.career.relate(`club:${t.id}`, u.id, best.tier >= 3 ? 4 : 2, `ranked: ${best.kind} in ${vars.mode}`);
    ctx.career.mail({ title: tx(X.T.agencyTitle, vars), body: tx(X.T.agencyBody, { ...vars, clubs: picked.map((t) => t.name).join(", "), club: mine ? mine.name : "" }) }, state);
    ctx.career.remember({ type: "ranked:interest", text: `${picked.map((t) => t.name).join(", ")} asked about ${u.name}`, players: [u.id], teams: picked.map((t) => t.id), data: { kind: best.kind, mode: best.mode } });
  }

  /** pros the user climbed past (known names only): a note, and now and then a word on Y */
  function passes(state, d, w, mode, before, after) {
    if (after <= before || !fxOn(state)) return;
    const u = userOf(state);
    const passed = W.ladder(w, mode)
      .filter((e) => e.kind === "p" && e.mmr >= before && e.mmr < after)
      .map((e) => playerOf(state, e.id))
      .filter((p) => p && (p.followers || 0) >= 15000)
      .sort((a, b) => (b.followers || 0) - (a.followers || 0));
    const p = passed.find((x) => !d.me.passed[`${mode}:${x.id}`]);
    if (!p) return;
    d.me.passed[`${mode}:${p.id}`] = state.currentDate;
    const rel = score(p.id, u.id);
    const salty = rel < -10 || W.h01(`${p.id}:salt`) < 0.3;
    ctx.career.relate(p.id, u.id, salty ? -1 : 0.8, salty ? "ranked: passed by the user" : "ranked: respect for the climb");
    note(state, d, "passed", { pid: p.id, name: p.name, mode });
    if (d.yDay === state.currentDate) return;
    d.yDay = state.currentDate;
    const vars = { target: `@${(league("handleFor") || ((n) => String(n).toLowerCase()))(u.name)}`, mode: R.MODE_KEYS[mode] };
    const key = salty ? "passedSalty" : "passedRespect";
    const variant = Math.floor(W.h01(`${p.id}:${state.currentDate}`) * X.T[key].length) % X.T[key].length;
    proPost(state, p, both(X.T[key][variant], vars), true);
  }

  /**
   * Now and then a post after a ranked game (posts.js: most games bring none, at most one a day, none when the
   * ranked effects are off). The opponent or the teammate (known pros) post through y-social, fans and the ranked
   * media account post as accounts. The game's own and y-social's match posts never see a ranked game.
   */
  function rankedPost(state, d, p, res, out, counted, u) {
    if (!fxOn(state) || !u) return null;
    const today = state.currentDate;
    if (d.postDay === today || d.yDay === today) return null;
    const handleFor = league("handleFor") || ((n) => String(n).toLowerCase().replace(/[^a-z0-9_]/g, ""));
    const proOf = (list) =>
      list
        .filter((e) => e.kind === "p")
        .map((e) => playerOf(state, e.id))
        .filter((x) => x && !x.isUser && !x.retired)
        .sort((a, b) => (b.followers || 0) - (a.followers || 0))[0] || null;
    const opp = proOf(p.opps);
    // the party mate speaks for the user's side when there is one
    const pal = Array.isArray(p.party) && p.party.length ? playerOf(state, p.party[0]) : null;
    const mate = pal && !pal.retired ? pal : proOf(p.mates);
    const mm = W.userMode(d.me, p.mode);
    const rankUp = !!counted && out.rankAfter.i > out.rankBefore.i;
    const rank = rankUp ? { en: R.rankName(R.TIERS[out.rankAfter.i], "en"), de: R.rankName(R.TIERS[out.rankAfter.i], "de") } : null;
    const o = {
      mode: p.mode,
      won: !!res.won,
      score: res.score,
      ot: !!res.ot,
      forfeit: !!res.forfeit,
      rankUp,
      rank,
      streak: mm.streak,
      target: `@${handleFor(u.name)}`,
      opp: opp ? { pro: true, id: opp.id, name: opp.name, handle: handleFor(opp.name), followers: opp.followers || 0 } : null,
      mate: mate ? { pro: true, id: mate.id, name: mate.name, handle: handleFor(mate.name) } : null,
      party: !!pal && mate === pal,
    };
    const post = P.pick(o, ctx.career.rand(`ranked:post:${p.id}:${today}`));
    if (!post) return null;
    d.postDay = today;
    const texts = { en: post.en, de: post.de };
    if (post.voice === "opp" || post.voice === "mate") proPost(state, post.voice === "opp" ? opp : mate, texts, true, { family: "ranked", userWon: !!res.won });
    else if (post.voice === "media") mediaPost(state, texts[lang()] || texts.en, u.id);
    else fanPost(state, post.author && post.author.handle, texts, u.id);
    ctx.log.info(`ranked post (${post.voice}, ${post.sit}, ${post.margin})`);
    return post;
  }
  function fanPost(state, handle, texts, targetId) {
    const h = String(handle || "rankedfan");
    return safe(
      "fan post",
      () =>
        ctx.career.post(
          { kind: "fan", authorId: -1, viewer: true, name: h, handle: h, club: "", followers: 300 + (W.hash(h) % 4000), verified: false, text: texts[lang()] || texts.en, ylang: lang(), textEn: texts.en, textDe: texts.de, ...(targetId != null ? { targetId, mention: true, seen: false, tone: "respect" } : {}) },
          state
        ),
      false
    );
  }

  // ------------------------------------------------------------------ a ranked match in Rocket League

  /**
   * The game plays 1v1, 2v2 and 3v3 for "kickoff" fixtures: { kickoff: true, teamSize, lineups: { teamId: [ids] } }
   * (teamSizeOf, sideLineup and lineupFor read them; userSideId is the user's club). They count as side fixtures:
   * no standings, no morale, no trust, no objectives. What the game would still do for them is switched off by
   * our hooks while one of our fixtures exists (stats into a sink, no form, no follower posts, no post prompt, no
   * day settling afterwards), and the unknown players get a body through league:playerById.
   */
  const LIVE_HOOKS = ["league:playerById", "league:withIntlStats", "league:applySeriesResult", "league:adjustUserStrength", "league:socialAfterMatch", "league:openUserPostPrompt", "league:nextUserSeries", "league:applyUserResult"];
  let liveOff = null; // removers of the live hooks
  let inRanked = 0; // inside the game's recording of our fixture
  const ghosts = new Map(); // id -> the body of an unknown player
  const isRanked = (fx) => !!(fx && fx.rlcRanked);
  const rankedFixtures = (state) => (state && Array.isArray(state.fixtures) ? state.fixtures.filter(isRanked) : []);

  function ghostOf(state, id) {
    if (ghosts.has(id)) return ghosts.get(id);
    for (const fx of rankedFixtures(state)) {
      const g = (fx.rlcRanked.ghosts || []).find((x) => x.id === id);
      if (!g) continue;
      const body = makeGhost(g);
      ghosts.set(id, body);
      return body;
    }
    return null;
  }
  function makeGhost(g) {
    const stats = () => ({ games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 });
    const es = league("emptyStats");
    const empty = () => (es ? safe("emptyStats", () => es(), stats()) : stats());
    return {
      id: g.id,
      name: g.name,
      teamId: -1,
      rating: g.rating,
      ratingExact: g.rating,
      age: g.age || 20,
      form: 0,
      isUser: false,
      nation: g.nation || null,
      retired: false,
      absence: null,
      morale: 72,
      moraleStage: "happy",
      wantsOut: false,
      refusing: false,
      benchedRun: 0,
      peakAge: 23,
      contractSeasons: 0,
      season: empty(),
      career: empty(),
      potential: g.rating,
      followers: g.followers || 300,
      wage: 0,
      freeAgent: true,
      rankedGhost: true,
    };
  }

  function installLive() {
    if (liveOff) return true;
    if (!LIVE_HOOKS.every((id) => ctx.hooks.has(id))) return false;
    const offs = [];
    const any = { anyCareer: true };
    offs.push(
      ctx.hooks.around(
        "league:playerById",
        (next, s, id, ...rest) => {
          const r = next(s, id, ...rest);
          if (r || !(Number(id) >= 1000000)) return r;
          return ghostOf(s, Number(id)) || r;
        },
        any
      )
    );
    // our fixture's stats go into a sink: the real season, intl and duel records stay untouched
    offs.push(
      ctx.hooks.around("league:withIntlStats", (next, s, fx, lineups, fn, ...rest) => {
        if (!isRanked(fx)) return next(s, fx, lineups, fn, ...rest);
        const swapped = [];
        const seen = new Set();
        const byId = league("playerById");
        for (const id of [].concat(...(lineups || []))) {
          if (seen.has(id)) continue;
          seen.add(id);
          const p = byId ? byId(s, id) : playerOf(s, id);
          if (!p) continue;
          swapped.push([p, p.season]);
          p.season = { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 };
        }
        inRanked++;
        try {
          return fn();
        } finally {
          inRanked--;
          for (const [p, season] of swapped) p.season = season;
        }
      }, any)
    );
    // The skips run outermost (high priority): a plugin that wraps the same game part (y-social's series posts
    // around socialAfterMatch) must not see our fixture either. Installed while a match runs, ours would else be
    // the innermost and the others would still run.
    const top = { anyCareer: true, priority: SKIP_PRIORITY };
    // no form change and no strength progress from a ranked game (ranked moves the MMR, not the career rating)
    offs.push(ctx.hooks.around("league:applySeriesResult", (next, ...args) => (inRanked > 0 ? undefined : next(...args)), top));
    offs.push(ctx.hooks.around("league:adjustUserStrength", (next, ...args) => (inRanked > 0 ? undefined : next(...args)), top));
    // no game posts about it (ranked has its own, rare ones: posts.js), no post prompt
    offs.push(ctx.hooks.around("league:socialAfterMatch", (next, s, rand, fx, ...rest) => (isRanked(fx) ? undefined : next(s, rand, fx, ...rest)), top));
    offs.push(ctx.hooks.around("league:openUserPostPrompt", (next, s, rand, fx, ...rest) => (isRanked(fx) ? undefined : next(s, rand, fx, ...rest)), top));
    // after the series the game settles the rest of the day: not for a ranked game
    offs.push(
      ctx.hooks.around("league:nextUserSeries", (next, s, rand, fid, ...rest) => {
        const fx = (s && Array.isArray(s.fixtures) ? s.fixtures : []).find((f) => f && f.id === fid);
        return isRanked(fx) ? null : next(s, rand, fid, ...rest);
      }, top)
    );
    // Rocket League's score line and kick-off card: the players, no club crests ("RANKED 1V1")
    if (ctx.hooks.has("main:scoreBugSpec")) {
      offs.push(
        ctx.hooks.after(
          "main:scoreBugSpec",
          (spec, args) => {
            const fx = args && args[0];
            if (!isRanked(fx) || !spec || fx.rlcRanked.scrim != null) return spec;
            return safe("score line", () => LV.rankedBug(spec, bugInfo(ctx.game.state(), fx)), spec);
          },
          any
        )
      );
    }
    // the game's full-time card in Rocket League after the series shows the clubs: none for ranked (our result
    // screen is in the hub); the rest of the game's flow after the series stays as it is
    if (ctx.hooks.has("main:raiseCurtain")) {
      offs.push(
        ctx.hooks.around(
          "main:raiseCurtain",
          (next, fx, kind, ...rest) => (isRanked(fx) && (kind === "game" || kind === "series") ? Promise.resolve() : next(fx, kind, ...rest)),
          top
        )
      );
    }
    // every bot of our match at its own strength (botTomlFor reads effRating(player) + points)
    if (ctx.hooks.has("main:botTomlFor")) {
      offs.push(
        ctx.hooks.around(
          "main:botTomlFor",
          (next, player, points, ...rest) => {
            const s = ctx.game.state();
            const fx = s && s.pendingMatch != null ? (s.fixtures || []).find((f) => f && f.id === s.pendingMatch) : null;
            const want = isRanked(fx) && player ? fx.rlcRanked.bots && fx.rlcRanked.bots[player.id] : null;
            if (!Number.isFinite(want)) return next(player, points, ...rest);
            return next(player, (Number(points) || 0) + (want - effRating(player)), ...rest);
          },
          any
        )
      );
    }
    offs.push(
      ctx.hooks.after("league:applyUserResult", (r, args) => {
        const s = args[0];
        const fx = args[1];
        if (isRanked(fx) && fx.played && !fx.rlcRanked.done) safe("ranked result", () => finishLive(s, fx));
        return r;
      }, any)
    );
    liveOff = offs;
    ctx.log.info("ranked match hooks on");
    return true;
  }
  function uninstallLive() {
    if (!liveOff) return;
    for (const off of liveOff) safe("unhook", () => off());
    liveOff = null;
    ghosts.clear();
    ctx.log.info("ranked match hooks off");
  }

  /** what the in-game score line shows for our fixture: the names of both sides and the user's rank (live.js) */
  /** the picture of a rank as the setting "Rank emblems" wants it: "rl/champion-1" (the game's), "champion" (ours) */
  function rankIcon(r) {
    const fam = { gc: "grand-champion", ssl: "supersonic-legend" }[r ? r.t : ""] || (r ? r.t : "unranked");
    let own = false;
    try {
      own = ctx.settings.get("rankIcons") === "own";
    } catch (e) {
      own = false;
    }
    if (own) return fam;
    return r && r.n ? `rl/${fam}-${r.n}` : `rl/${fam}`;
  }
  /** a rank for the scoreboard: its name with the division in both languages and its picture */
  const rankPart = (r) => (r ? { i: r.i, div: r.div, de: R.rankName(r, "de", true), en: R.rankName(r, "en", true), icon: rankIcon(r) } : null);
  /** the hub's menu runs inside Rocket League (plugin "ingame") */
  const gameMenuOn = () => !!(/** @type {any} */ (globalThis).__rlcIngameHost);
  // The game reads only the board folder. Keep career images and paths out of command files.
  function menuReport(state, r) {
    if (gameMenuOn()) return null; // that menu has a result screen of its own (ingame/ui/result.js)
    const folder = bmFolder();
    if (!folder) return null;
    const dir = path.join(folder.root, "board");
    fs.mkdirSync(dir, {recursive:true});
    const assets = path.join(__dirname, "..", "..", "assets");
    const exportAsset = (src, file) => {
      const dst = path.join(dir, file);
      if (!fs.existsSync(dst) && fs.existsSync(src)) fs.copyFileSync(src, dst);
    };
    for (const font of ["space-grotesk", "manrope", "unbounded", "ibm-plex-mono"])
      exportAsset(path.join(assets, "ranked", "postmatch", font + ".ttf"), "bh-" + font + ".ttf");
    exportAsset(path.join(assets, "ranked", "postmatch", "arena.jpg"), "bh-arena.jpg");
    exportAsset(path.join(assets, "ranked", "postmatch", "nexus.png"), "bh-nexus-v2.png");
    const image = state.profile?.avatar || (ctx.services.has("career-portrait")
      ? ctx.services.get("career-portrait").forPlayer(userOf(state)?.name)
      : null);
    let avatar = "";
    // car-presets makes the picture a file the game can load ("" while a WebP is still being turned into a PNG)
    if (image && ctx.services.has("board-picture")) avatar = ctx.services.get("board-picture").file(dir, image);
    const row = (p,team,me=false) => {
      const rank = me && !r.placed ? null : R.rankOf(p.mmr,r.mode);
      const icon = rankIcon(rank);
      const logo = "bh-" + icon.replace("/", "-") + ".png";
      exportAsset(path.join(assets,"ranks",icon+".png"),logo);
      const tier = rank ? rank.i : -1;
      const code = tier < 0 ? "Unranked" : tier === 21 ? "SSL" :
        ["B","S","G","P","D","C","GC"][Math.floor(tier/3)] + (tier%3+1) + " DIV" + rank.div;
      return {team, me, name:p.name, mmr:Math.round(p.mmr), code, logo};
    };
    const people = [row({name:r.playerName || userOf(state)?.name, mmr:r.mmr},0,true),
      ...r.mates.map(p=>row(p,0)), ...r.opps.map(p=>row(p,1))];
    const who = e => e.me ? people[0].name : people.find(p=>p.team===e.team && p.name===e.name)?.name ||
      people.filter(p=>p.team===e.team)[e.slot]?.name || e.name;
    const moments = (r.events || []).filter(e=>e.kind!=="OT").map(e=>({
      goal:e.kind==="Goal", team:e.team, at:e.at, who:who(e), speed:e.speed, assist:e.assist && who(e.assist)
    }));
    const rank = R.rankOf(r.mmr,r.mode);
    return {id:String(r.id), today:r.today ?? data(state).me.today?.games ?? 0, people, avatar, moments, ot:!!r.ot, delta:r.delta,
      rank:r.placed ? R.rankName(rank,"en",true) : "Placement matches", lo:rank.lo, hi:rank.hi};
  }
  function myRankPart(state, d, p) {
    const pl = R.placement(W.userMode(d.me, p.mode).placed, placements(state));
    if (pl.done && p.userMmr != null) return rankPart(R.rankOf(p.userMmr, p.mode));
    const at = `${pl.played + 1}/${pl.of}`;
    return { i: -1, div: 0, de: `Platzierung ${at}`, en: `Placement ${at}`, icon: rankIcon(null) };
  }
  const oppRankPart = (p) => (p.opps && p.opps.length ? rankPart(R.rankOf(R.avg(p.opps.map((e) => e.mmr)), p.mode)) : null);

  function bugInfo(state, fx) {
    const d = data(state);
    const p = d.pending && d.pending.fixtureId === fx.id ? d.pending : null;
    const u = userOf(state);
    const mode = Number(fx.rlcRanked.mode) || 2;
    const mine = [u ? u.name : "You", ...(p ? p.mates.map(gameNameOf) : [])];
    const theirs = p ? p.opps.map(gameNameOf) : [((teamOf(state, fx.awayId) || {}).name || "?")];
    const m = W.userMode(d.me, mode);
    const pl = R.placement(m.placed, placements(state));
    const r = pl.done && m.mmr != null ? R.rankOf(m.mmr, mode) : null;
    const clans = clanMatch(state,p);
    return { mode, mine: clans?.blue.name ? [clans.blue.name] : clans?.blue.names || mine,
      theirs: clans?.orange.name ? [clans.orange.name] : clans?.orange.names || theirs, rank: r ? R.rankName(r, "en", true) : null, placement: pl.done ? null : `${pl.played + 1}/${pl.of}` };
  }

  /** an opponent club for the fixture: the club of a pro in the other line-up, else one of the region */
  function awayClub(state, p) {
    const user = teamOf(state, state.userTeamId);
    for (const e of p.opps) {
      if (e.kind !== "p") continue;
      const t = teamOf(state, (playerOf(state, e.id) || {}).teamId);
      if (t && t.id !== user.id && !t.national && !t.duelSide) return t;
    }
    const list = state.teams.filter((t) => t && t.id !== user.id && !t.national && !t.duelSide && Array.isArray(t.playerIds));
    const local = list.filter((t) => t.region === user.region);
    const pool = local.length ? local : list;
    if (!pool.length) return null;
    return pool[W.hash(`${p.id}:${state.currentDate}`) % pool.length];
  }

  /**
   * The top of a ranked mode: the #5 of the world plays like the five best pros of the career (their match rating). Of
   * the whole world, with the free agents too when they are out of ranked: the same MMR always means the same bots.
   */
  function topAnchor(state, w, mode) {
    const list = W.ladder(w, mode, { all: true });
    const at = list[Math.min(4, list.length - 1)];
    const best = state.players
      .filter((p) => isPro(state, p))
      .map((p) => effRating(p))
      .sort((a, b) => b - a)
      .slice(0, 5);
    return { mmr: at ? at.mmr : W.toWorld(w, mode, R.skillOfRating(92, mode)), rating: best.length ? Math.round(R.avg(best) * 10) / 10 : 90 };
  }

  /** a queued match with a co-op friend in it (queued together, whether or not they are still there) */
  /** the co-op friends of a queued match: in the party, or real people of the career in it from the shared queue
   *  (as mates or opponents) */
  const coopIdsOf = (state, p) =>
    p ? [...new Set([...(p.party || []), ...[...(p.mates || []), ...(p.opps || [])].filter((e) => e && e.kind === "p").map((e) => e.id)])].filter((id) => isCoop(playerOf(state, id))) : [];
  const isCoopMatch = (state, p) => !!p && (!!p.coop || coopIdsOf(state, p).length > 0);
  /**
   * The co-op friends of the queued match who are not there any more: left the party, offline, gone from the
   * career. [{ pid, name, why: "left" | "offline" }]
   */
  function coopGone(state, d) {
    const p = d.pending;
    if (!isCoopMatch(state, p)) return [];
    const s = CO().svc();
    const out = [];
    for (const pid of coopIdsOf(state, p)) {
      const f = s ? safe("coop friend", () => s.friendOfPlayer(pid), null) : null;
      const name = (f && f.name) || (playerOf(state, pid) || {}).name || "?";
      // from the shared queue: in the career party is enough (not in ranked's party of the day)
      const fromQueue = Array.isArray(p.pool) && p.pool.includes(pid);
      if ((!fromQueue && !mateOf(d, pid)) || !f || !f.inParty) out.push({ pid, name, why: "left" });
      else if (!f.online) out.push({ pid, name, why: "offline" });
    }
    return out;
  }
  /**
   * Like Rocket League when a party member leaves: a co-op match that is not on yet is called off. Nothing counts
   * for anybody; the window closes the match screen and says why. Returns true when it was called off.
   */
  function voidCoop(state, d, why, name) {
    const p = d.pending;
    if (!p || p.started || !isCoopMatch(state, p)) return false;
    ctx.log.info(`ranked co-op: ${p.id} called off (${why}${name ? ": " + name : ""}): no MMR change`);
    d.pending = null;
    CO().phase("idle");
    backToPool(p, "called off");
    ctx.ui.push("cancelled", { coop: true, why, name: name || "" });
    return true;
  }
  /** a co-op match whose friend is gone is called off at once (the party changed, the friend went offline, play) */
  function checkCoop(state, d) {
    const gone = coopGone(state, d);
    return gone.length ? voidCoop(state, d, gone[0].why, gone[0].name) : false;
  }

  function playReal(state, d) {
    const p = d.pending;
    // a co-op match whose friend is not there any more is not played without them: it is called off
    if (isCoopMatch(state, p) && checkCoop(state, d)) {
      saveQuietly();
      return X.ERR("coopGone");
    }
    // with co-op friends (a party, or the shared queue): the host's game hosts the match, the friends join, the bots
    // come from RLBot (coop.js)
    if (isCoopMatch(state, p)) {
      if (setting("playInRL", state) === false) return X.ERR("off");
      if (state.pendingMatch != null || ctx.game.matchRunning()) return X.ERR("match");
      // rankParts: the board's ranks, as a fixture of our own would carry them (rlcRanked.rank / .opp)
      const rankParts = safe("coop rank parts", () => ({ rank: myRankPart(state, d, p), opp: oppRankPart(p) }), null);
      return CO().play(state, d, { mainFn, topAnchor, teamOf, awayClub, makeGhost, effRating, started: coopStarted, forfeit: sendCoopForfeit, rankParts, boardPeople });
    }
    const st = rlStatus(state, p.mode);
    if (!st.ok) return X.ERR(st.why);
    const play = mainFn("playMatch");
    const w = world(state, d);
    const u = userOf(state);
    const home = teamOf(state, state.userTeamId);
    const away = awayClub(state, p);
    if (!home || !away) return X.ERR("club");
    // How strong each bot plays: its MMR measured from the top of the ranked world (rating.js botRatingFor) plus its
    // form for this match. The game puts that rating onto the user's difficulty (engine.botRating).
    const top = topAnchor(state, w, p.mode);
    const gs = [];
    const bots = {};
    // every player's rank (ranked tier index) + MMR/Peak meta: the titles plugin dresses the lobby by it
    const tiers = {};
    const meta = {};
    const idOf = (e, k) => {
      const want = R.botRatingFor(e.mmr, p.mode, top, w.top) + (Number(e.form) || 0);
      const peakEst = Math.round(Number(e.peakMmr || e.mmr) + (e.kind === "p" ? 90 : (W.hash(`pk:${e.name}`) % 160)));
      if (e.kind === "p" && playerOf(state, e.id)) {
        bots[e.id] = Math.round(want * 10) / 10;
        tiers[e.id] = R.rankOf(e.mmr, p.mode).i;
        meta[e.id] = { mmr: Math.round(e.mmr), peakMmr: peakEst };
        return e.id;
      }
      const id = e.kind === "r" ? e.id : 2000000 + (W.hash(`${p.id}:${k}`) % 900000);
      bots[id] = Math.round(want * 10) / 10;
      tiers[id] = R.rankOf(e.mmr, p.mode).i;
      meta[id] = { mmr: Math.round(e.mmr), peakMmr: peakEst };
      const row = e.kind === "r" ? W.findRandom(w, e.id) : null;
      gs.push({ id, name: String(e.name || "Player").slice(0, 20), rating: Math.round(R.clamp(want, 40, 99)), age: row ? Math.floor(W.ageOf(row[3], state.currentDate)) : 19 });
      return id;
    };
    const mates = p.mates.map((e, k) => idOf(e, `m${k}`));
    const opps = p.opps.map((e, k) => idOf(e, `o${k}`));
    // without our per-bot hook (main:botTomlFor) the side's bot shift carries the average gap, as far as it goes
    const perBot = ctx.hooks.has("main:botTomlFor");
    const shiftOf = (ids) => {
      if (perBot || !ids.length) return 0;
      const gap = R.avg(ids.map((id) => bots[id] - R.clamp(effRating(playerOf(state, id) || { rating: R.clamp(bots[id], 40, 99) }), 40, 99)));
      return Math.round(R.clamp(gap, -30, 10));
    };
    const fid = state.nextId++;
    const fx = {
      id: fid,
      kickoff: true,
      teamSize: p.mode,
      lineups: { [home.id]: [u.id, ...mates], [away.id]: opps },
      homeId: home.id,
      awayId: away.id,
      date: state.currentDate,
      played: false,
      overtime: false,
      userPlayed: false,
      bestOf: 1,
      games: [],
      homeWins: 0,
      awayWins: 0,
      homeGoals: 0,
      awayGoals: 0,
      scorerIds: [],
      assistIds: [],
      stage: "ranked",
      // set only for duel events by the game; other plugins (records) leave fixtures with a mode alone
      mode: "ranked",
      round: 0,
      botShift: { mine: shiftOf(mates), opp: shiftOf(opps) },
      // for the scoreboard in Rocket League (car-presets board.js): your rank with its division, the opponents' average
      rlcRanked: { id: p.id, timeline: require("crypto").randomBytes(16).toString("hex"), mode: p.mode, ghosts: gs, bots, tiers, meta, top, done: false, rank: myRankPart(state, d, p), opp: oppRankPart(p), vs: starsIn(p.opps) },
    };
    state.fixtures.push(fx);
    if (!installLive()) {
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      return X.ERR("game");
    }
    p.fixtureId = fid;
    p.started = true;
    p.found = true;
    p.failed = false;
    const ratings = (ids) => ids.map((id) => bots[id]).join("/");
    ctx.log.info(`ranked ${R.MODE_KEYS[p.mode]} in Rocket League: fixture ${fid} (${home.name} vs ${away.name}), top #5 ${top.mmr} MMR = rating ${top.rating}, bots ${ratings(mates) || "-"} vs ${ratings(opps)}${perBot ? "" : `, bot shift ${fx.botShift.mine}/${fx.botShift.opp}`}`);
    safe("forfeit profile", () => sendForfeitProfile(state, d, fx, p, opps));
    safe("hold kickoff", () => sendHold(state, d, fx));
    try {
      const r = play(fid, false);
      if (r && typeof r.then === "function") r.catch((e) => ctx.log.warn("playMatch: " + (e && e.message)));
    } catch (e) {
      ctx.log.error("playMatch failed:", e);
      p.started = false;
      p.fixtureId = null;
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      return X.ERR("game");
    }
    return { ok: true, started: true, fixtureId: fid };
  }

  /** the stat lines of one side of our game for the result screen (names from the players and the ghosts) */
  function linesOf(state, fx, lines) {
    const ghostsOf = new Map(((fx.rlcRanked && fx.rlcRanked.ghosts) || []).map((g) => [g.id, g.name]));
    return (Array.isArray(lines) ? lines : [])
      .filter((l) => l && l.id != null)
      .map((l) => {
        const p = playerOf(state, l.id);
        return {
          id: l.id,
          me: l.id === state.userPlayerId,
          name: p ? p.name : ghostsOf.get(l.id) || "?",
          score: Number(l.score) || 0,
          goals: Number(l.goals) || 0,
          assists: Number(l.assists) || 0,
          saves: Number(l.saves) || 0,
          shots: Number(l.shots) || 0,
        };
      })
      .slice(0, 3);
  }

  // ------------------------------------------------------------------ forfeits: the link to our BakkesMod plugin
  //
  // forfeit.js decides who has which nerve; the plugin rolls in the match. Commands go to the plugin's to-game
  // folder (one file each, the protocol of bakkesmod/README.md). Its "forfeit" event comes back through car-presets,
  // which reads the plugin's events and passes this one on as "bm:forfeit" { match, team, score, elapsed }.

  const ffReports = new Map(); // fixture id -> the plugin's report
  let ffCounter = 0;
  let ffWait = null; // { fid, ok, timer }: a match ended without a result while a forfeit report may still be on its way
  let ffDone = null; // { fid, logId }: the last finished match, for a report that comes after its result
  const FF_WAIT_MS = 2000; // car-presets reads the plugin's events every 0.8 s
  function bmFolder() {
    const f = mainFn("bmDir");
    let dir = null;
    try {
      dir = f ? f() : null;
    } catch (e) {
      dir = null;
    }
    if (typeof dir !== "string" || !dir) return null;
    const root = path.join(dir, "data", "rlcareercore");
    return { root, inbox: path.join(root, "to-game") };
  }
  /** one command for the plugin; false when there is no plugin folder (it never ran: nobody to talk to) */
  function bmSend(cmd) {
    const b = bmFolder();
    if (!b || !fs.existsSync(b.root)) return false;
    const now = Date.now();
    // names sort by time like the other commands; our counter starts at 5000 so a name is never the same as theirs
    const name = `${String(now).padStart(13, "0")}-${String(5000 + (ffCounter++ % 5000)).padStart(4, "0")}.json`;
    fs.mkdirSync(b.inbox, { recursive: true });
    const file = path.join(b.inbox, name);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, kind: "rlcareercore-command", at: now, ...cmd }), "utf8");
    fs.renameSync(tmp, file);
    return true;
  }
  /** a ranked match in Rocket League: the opponents' nerve to the plugin, and whether the user may give up */
  function sendForfeitProfile(state, d, fx, p, oppIds) {
    const bots = setting("forfeits", state) !== false;
    const mine = setting("forfeitMine", state) !== false;
    if (!bots && !mine) return null;
    const me = playerOf(state, state.userPlayerId);
    const clans = clanMatch(state,p);
    const you = mine ? { names: clans?.blue.gameNames || [(me && (me.name || me.nick)) || "?", ...(p.mates || []).map((e) => gameNameOf(e) || "?")] } : null;
    const players = p.opps.map((e, k) => {
      const pro = e.kind === "p" ? playerOf(state, e.id) : null;
      const c = pro ? ctx.career.peekCondition(pro) : null;
      return { name: clans?.orange.gameNames[k] || gameNameOf(e) || "?", rating: fx.rlcRanked.bots[oppIds[k]], pro: !!pro, mind: c ? c.mind : null, form: Number(e.form) || 0 };
    });
    const orange = bots ? F.teamProfile(players, { seed: `${p.id}:${fx.id}:${state.currentDate}` }) : null;
    if (!orange && !you) return null;
    if (d.ffOpen != null && d.ffOpen !== fx.id) clearForfeit(d, "a new ranked match");
    if (!bmSend(F.command(fx.id, p.mode, { orange, blue: null }, you))) return null;
    d.ffOpen = fx.id;
    if (you) ctx.log.info(`ranked: you may forfeit fixture ${fx.id} (pause menu, when behind)`);
    if (!orange) return null;
    fx.rlcRanked.forfeit = { tolerance: orange.tolerance, perGoal: orange.perGoal, votes: orange.votes };
    ctx.log.info(`ranked forfeit profile sent (fixture ${fx.id}): orange ${orange.names.join("/")} from ${orange.tolerance} goals down, ${orange.perGoal} a goal, time ${orange.timeWeight}, grit ${orange.grit.join("/")}`);
    return orange;
  }
  /**
   * The first kickoff waits for the user: the plugin holds the countdown of the first kickoff until Rocket League
   * is in front and the user presses a key or a button (alt-tabbed, the match never runs away without him).
   */
  function sendHold(state, d, fx) {
    if (setting("holdKickoff", state) === false) return false;
    if (!bmSend({ cmd: "hold-kickoff", match: fx.id, on: true, release: "focus+input", timeout: 300 })) return false;
    d.holdOpen = fx.id;
    return true;
  }
  /** the profile and the kickoff hold off again (match over, cancelled, or another match starts) */
  /**
   * A co-op match (the host's game is the LAN server, no fixture): the opponents' forfeit profile as in a solo ranked
   * match. The plugin watches any match it serves; its number is the co-op match's. The user's own forfeit stays off
   * here (a party would have to vote together).
   */
  function sendCoopForfeit(state, d, p, opps) {
    if (setting("forfeits", state) === false || !opps.length) return null;
    const players = opps.map((b) => {
      const e = b.entry || {};
      const pro = e.kind === "p" ? playerOf(state, e.id) : null;
      const c = pro ? ctx.career.peekCondition(pro) : null;
      return { name: b.name || "?", rating: b.rating, pro: !!pro, mind: c ? c.mind : null, form: Number(e.form) || 0 };
    });
    const orange = F.teamProfile(players, { seed: `${p.id}:coop:${state.currentDate}` });
    if (!orange) return null;
    const num = 100000 + (W.hash(String(p.id)) % 1900000000);
    if (d.ffOpen != null && d.ffOpen !== num) clearForfeit(d, "a new ranked match");
    if (!bmSend(F.command(num, p.mode, { orange, blue: null }, null))) return null;
    d.ffOpen = num;
    ctx.log.info(`ranked co-op forfeit profile sent (match ${p.id}): orange ${orange.names.join("/")} from ${orange.tolerance} goals down, ${orange.perGoal} a goal`);
    return orange;
  }

  function clearForfeit(d, why) {
    if (d.holdOpen != null) {
      const hid = d.holdOpen;
      d.holdOpen = null;
      safe("hold clear", () => bmSend({ cmd: "hold-kickoff", match: hid, on: false }), false);
    }
    if (d.ffOpen == null) return;
    const id = d.ffOpen;
    d.ffOpen = null;
    if (safe("forfeit clear", () => bmSend(F.command(id, null, {})), false)) ctx.log.info(`ranked forfeit profile cleared (fixture ${id}, ${why})`);
  }
  /** did the opponents of this fixture give up? { names, votes, elapsed, score } | null */
  function forfeitOf(fx, p, won) {
    const rep = ffReports.get(fx.id);
    if (!rep) return null;
    // the user gave up (their team is blue): a loss with the score it had
    if (rep.team === "blue" && !won) return { team: "blue", mine: true, names: [], votes: 1, elapsed: rep.elapsed, score: rep.score };
    if (rep.team !== "orange" || !won) return null;
    return { team: "orange", names: p.opps.map((e) => e.name), votes: p.opps.length, elapsed: rep.elapsed, score: rep.score };
  }

  // ------------------------------------------------------------------ played together (co-op friends, coop.js)

  /** the start is through (the match is on) or was given up (nothing counts; it can be started again) */
  function coopStarted(id, r) {
    const state = ctx.game.state();
    if (!isCareer(state)) return;
    const d = data(state);
    const p = d.pending;
    if (!p || p.id !== id || !p.coop) return;
    if (r.ok) {
      p.coop.stage = "playing";
      ctx.ui.push("coopStage", { id, stage: "playing" });
      return;
    }
    p.started = false;
    p.failed = true;
    p.coop.why = String(r.why || "error");
    clearForfeit(d, "co-op start given up");
    ctx.log.info(`ranked co-op: the start of ${id} was given up (${p.coop.why}); nothing counts`);
    saveQuietly();
    ctx.ui.push("failed", { ok: false, coop: true, why: p.coop.why });
  }

  /** the co-op match ended in Rocket League: it counts for everyone in it */
  function finishCoop(state, ev) {
    const d = data(state);
    const p = d.pending;
    if (!p || p.id !== ev.match || !p.coop) {
      ctx.log.warn("ranked co-op: a result without its match: ignored");
      return;
    }
    clearForfeit(d, "co-op match over");
    const res = CO().resultOf(state, p, ev);
    const before = CO().mmrBefore(state, d, p);
    const r = resolve(state, d, res);
    ctx.log.info(`ranked co-op result applied: ${R.MODE_KEYS[r.mode]} ${r.won ? "won" : "lost"} ${res.score[0]}-${res.score[1]}${res.ot ? " OT" : ""}, MMR ${r.before} -> ${r.mmr} (${r.delta >= 0 ? "+" : ""}${r.delta})`);
    CO().sendResults(state, d, p, res, r, before);
    poolDone(p, "done");
    CO().phase("result");
    d.last = { ...r, seen: false };
    ctx.ui.push("result", r);
    // the next match from the game, as after a solo match: the host holds to search again (the owner: "searching
    // again did not work", the hold had no offer behind it in co-op)
    safe("next offer", () => nextOffer(state, { ...r, how: "rl" }));
    saveQuietly();
  }

  function readTimeline(token) {
    if (!token || !/^[a-f0-9]{32}$/.test(token)) return [];
    const file = path.join(require("os").tmpdir(), "boosthub-" + token + ".json");
    try {
      const events = JSON.parse(fs.readFileSync(file, "utf8"));
      fs.unlinkSync(file);
      return Array.isArray(events) ? events : [];
    } catch (e) {
      return [];
    }
  }

  let purgeTimer = null;
  function finishLive(state, fx, ffOnly) {
    if (fx.rlcRanked && fx.rlcRanked.scrim != null) return finishScrim(state, fx);
    const d = data(state);
    const p = d.pending;
    fx.rlcRanked.done = true;
    if (!p || p.id !== fx.rlcRanked.id) {
      ctx.log.warn("ranked result without its queued match: ignored");
      return;
    }
    const g = (fx.games || [])[0] || {};
    // ffOnly: the plugin ended the match by a forfeit and the game recorded no result: the report's score counts
    // (orange gave up: a win; blue, the user's side, gave up: a loss)
    const mineFf = !!ffOnly && ffOnly.team === "blue";
    const won = ffOnly ? !mineFf : (Number(fx.homeWins) || 0) > (Number(fx.awayWins) || 0);
    const score = ffOnly ? [ffOnly.score[0], ffOnly.score[1]] : [Number(g.homeGoals) || 0, Number(g.awayGoals) || 0];
    const line = (g.homeLines || []).find((l) => l && l.id === state.userPlayerId) || null;
    const lines = { mine: linesOf(state, fx, g.homeLines), theirs: linesOf(state, fx, g.awayLines) };
    const forfeit = ffOnly
      ? mineFf
        ? { team: "blue", mine: true, names: [], votes: 1, elapsed: ffOnly.elapsed, score: ffOnly.score }
        : { team: "orange", names: p.opps.map((e) => e.name), votes: p.opps.length, elapsed: ffOnly.elapsed, score: ffOnly.score }
      : forfeitOf(fx, p, won);
    const chat = safe("quick chat", () => require("./quick-chat").read(fx.rlcRanked.timeline), 0);
    const r = resolve(state, d, { chat, events: readTimeline(fx.rlcRanked.timeline), mvpId: fx.mvpId, won, score, ot: !ffOnly && !!g.overtime, how: "rl", line: line ? { goals: line.goals | 0, assists: line.assists | 0, saves: line.saves | 0, shots: line.shots | 0, mvp: fx.mvpId === state.userPlayerId } : null, lines, forfeit });
    clearForfeit(d, "match over");
    ffReports.delete(fx.id);
    ffDone = { fid: fx.id, logId: r.id, won: !!r.won, forfeit: !!forfeit };
    ctx.log.info(`ranked result applied: ${R.MODE_KEYS[r.mode]} ${r.won ? "won" : "lost"} ${score[0]}-${score[1]}${r.ot ? " OT" : ""}${forfeit ? (forfeit.mine ? " (you forfeited)" : ` by forfeit (${forfeit.votes}/${forfeit.votes})`) : ""}, MMR ${r.before} -> ${r.mmr} (${r.delta >= 0 ? "+" : ""}${r.delta})${r.placed ? `, ${R.rankName(R.rankOf(r.mmr, r.mode), "en", true)}` : `, placement ${r.placement.played}/${r.placement.of}`} (fixture ${fx.id})`);
    r.fixtureId = fx.id;
    // the window may be busy (the game's own screens after a match): the result waits until it was shown
    d.last = { ...r, seen: false };
    ctx.ui.push("result", r);
    safe("next offer", () => nextOffer(state, r));
    // our fixture leaves the career as soon as the game is through with it (before the "match finished" listeners
    // of other plugins and before the window asks for the state again: no full-time screen of the game, no
    // records, no rival meetings from a ranked game)
    const later = typeof queueMicrotask === "function" ? queueMicrotask : (f) => Promise.resolve().then(f);
    later(() =>
      safe("purge", () => {
        const s = ctx.game.state();
        if (s === state && s.pendingMatch !== fx.id && purge(s, data(s))) saveQuietly();
      })
    );
    if (purgeTimer) clearTimeout(purgeTimer);
    purgeTimer = setTimeout(() => {
      purgeTimer = null;
      safe("purge", () => {
        const s = ctx.game.state();
        if (s && s.pendingMatch == null && purge(s, data(s))) saveQuietly();
      });
    }, 120000);
    if (purgeTimer && typeof purgeTimer.unref === "function") purgeTimer.unref();
  }

  /**
   * Write the save after we cleaned up (our played fixture gone, the result seen). Without it the save on disk
   * keeps them until the game saves next: a restart then shows the old result again, or the game's own
   * screens of a ranked fixture.
   */
  function saveQuietly() {
    if (ctx.game.matchRunning()) return;
    try {
      ctx.game.save();
    } catch (e) {
      ctx.log.warn("could not save: " + e.message);
    }
  }

  /**
   * Our fixtures leave the career again: played ones once the game is done with them, unplayed ones that are
   * not being played (cancelled, the game could not start) at once; the queued match can then be played again.
   */
  function purge(state, d) {
    const list = rankedFixtures(state);
    if (!list.length) {
      uninstallLive();
      return 0;
    }
    let n = 0;
    for (const fx of list) {
      if (state.pendingMatch === fx.id) continue;
      // a forfeit report may still be on its way for it (a moment after the match ended)
      if (ffWait && ffWait.fid === fx.id && !fx.played) continue;
      if (!fx.played && d.pending && d.pending.fixtureId === fx.id) {
        if (d.pending.abort) {
          // cancelled by the user: the match is gone, no MMR change
          ctx.log.info(`ranked match cancelled: fixture ${fx.id} dropped, no MMR change`);
          d.pending = null;
          clearForfeit(d, "cancelled");
        } else {
          d.pending.fixtureId = null;
          d.pending.started = false;
          // found and not played: it can be started again, or simulated as a last resort (past the daily cap)
          d.pending.failed = true;
          clearForfeit(d, "the match did not happen");
        }
      }
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      n++;
    }
    if (!rankedFixtures(state).length) uninstallLive();
    else installLive();
    return n;
  }

  // ------------------------------------------------------------------ events

  ctx.events.on("game:day-advanced", ({ state }) => daily(state));
  // co-op: a friend joined or left the party, their game changed, the start's steps, the result
  // the friend's side: their party changed (joined, the host's numbers, the search) -> the Play page follows
  ctx.events.on("coop:friend-party", () => safe("coop friend party", () => ctx.ui.push("party", { kind: "friend" })));
  // the host's side: every mate's rank in the party's mode, for the friends' screens (the same numbers everywhere)
  const lendRanks = () => {
    const s = CO().svc();
    // our own ranks, for the friends' leaderboards (they play careers of their own, we are not in them)
    if (s && typeof s.useMyRanks === "function")
      s.useMyRanks(() => {
        const state = ctx.game.state();
        if (!isCareer(state)) return null;
        const out = { region: "", org: "", modes: {} };
        const u = userOf(state);
        if (!on(state) || !isPlayer(state) || !u) return out;
        const d = data(state);
        out.region = regionOf(state, u);
        out.org = (teamOf(state, u.teamId) || {}).abbrev || "";
        for (const mode of R.MODES) {
          const e = userLadderEntry(state, d, mode);
          if (e) out.modes[mode] = { mmr: Math.round(e.mmr), peak: Math.round(Number(e.peak) || e.mmr), games: e.games || 0 };
        }
        return out;
      });
    if (!s || typeof s.useMateInfo !== "function") return;
    s.useMateInfo((pid, mode) => {
      const state = ctx.game.state();
      if (!on(state) || !isPlayer(state)) return null;
      const d = data(state);
      const w = world(state, d);
      const u = userOf(state);
      const m = Number(mode) === 3 ? 3 : Number(mode) === 1 ? 1 : 2;
      const mmr = u && pid === u.id ? W.userMode(d.me, m).mmr : (W.statsOf(w, "p" + pid, m) || {}).mmr;
      if (mmr == null) return null;
      const rk = R.rankOf(mmr, m);
      return { mmr: Math.round(mmr), tier: rk.i, div: rk.div };
    });
  };
  ctx.events.on("services:provided", ({ name }) => name === "coop" && lendRanks());
  // the MMR moves in many places (a match, a co-op result, the season's end, a new start): compared now and then, the
  // coop plugin sends only a change
  const tellRanks = () =>
    safe("coop my ranks", () => {
      const s = CO().svc();
      if (s && typeof s.ranksChanged === "function") s.ranksChanged();
    });
  const ranksTimer = setInterval(tellRanks, 5000);
  if (ranksTimer.unref) ranksTimer.unref();
  ctx.events.on("core:stopping", () => clearInterval(ranksTimer));
  setTimeout(() => safe("coop ranks", lendRanks), 0);
  ctx.events.on("coop:party", (ev) =>
    safe("coop party", () => {
      const state = ctx.game.state();
      if (!on(state) || !isPlayer(state)) return;
      const d = data(state);
      if (d.me.party && d.me.party.since !== state.currentDate) endParty(state, d, "day");
      // a friend of the shared queue who left: out of the queue, their seat in a searching match back to the queue
      if (ev.kind === "leave" && Number.isFinite(Number(ev.playerId))) unpool(state, Number(ev.playerId), "left the party");
      // joining the career party is not queuing together: each searches on their own (the shared queue); ranked's
      // party of the day is for an invite to ranked only
      const changed = ev.kind === "join" && ev.for === "career" ? false : CO().onParty(state, d, ev);
      // a friend of the queued match left or went offline: the match is called off (like Rocket League)
      const voided = checkCoop(state, d);
      if ((changed && ev.kind !== "game") || voided) saveQuietly();
      ctx.ui.push("party", { kind: ev.kind });
    })
  );
  // ------------------------------------------------------------------ the shared queue (co-op)
  //
  // Every real person of the career searches ranked on their own, like in Rocket League: the friends of the career
  // party from their own hub (coop "q:enter"), the user here. Who searches the same mode at the same time, close in
  // MMR (the allowed gap grows with the wait, as the real queue widens), lands in the same match, on a random side:
  // a friend takes the seat of a queue player in the user's found match, as a mate or an opponent. Nobody sets up
  // "against him" beforehand. The match is the user's (this PC hosts it, coop.js); MMR and results as always.
  const pool = new Map(); // pid -> { id, name, mode, since }
  const POOL = require("./pool");
  /** a friend's search as their screen shows it: searching (with the match once they are in one), over (why) */
  function qTell(pid, phase, mode, why, withView) {
    const s = CO().svc();
    if (!s || typeof s.queueState !== "function") return;
    const state = ctx.game.state();
    const view = withView && isCareer(state) ? safe("queue view", () => guestView(state, data(state)), null) : null;
    safe("queue state", () => s.queueState(pid, phase, mode, view, why || ""));
  }
  /** may this seat of the user's match go to a friend from the queue (a player of the queue, not a party mate or a
   *  person, not the partner the user met) */
  const poolSeat = (state, p, e) => !!e && !(e.kind === "p" && (isCoop(playerOf(state, e.id)) || (p.party || []).includes(e.id) || e.id === p.met));
  /** friends of the queue into the user's searching match, when they fit */
  function tryMerge(state, d) {
    const p = d.pending;
    if (!pool.size || !p || p.found || p.started || p.how === "sim" || p.failed) return false;
    const s = CO().svc();
    if (!s) return false;
    const w = world(state, d);
    const now = Date.now();
    const ref = p.partyMmr != null ? p.partyMmr : p.userMmr;
    let merged = 0;
    for (const [pid, f] of [...pool]) {
      if (f.mode !== p.mode) continue;
      if (coopIdsOf(state, p).includes(pid)) {
        pool.delete(pid);
        continue;
      }
      const st = W.statsOf(w, "p" + pid, p.mode);
      const fo = safe("coop friend", () => s.friendOfPlayer(pid), null);
      if (!st || !fo || !fo.online || !fo.inParty || fo.game !== "ready") continue;
      if (!POOL.fits({ mode: p.mode, mmr: ref, since: p.queuedAt }, { mode: f.mode, mmr: st.mmr, since: f.since }, now)) continue;
      // a random side, like the real queue (1v1: the other one); the seat of the queue player closest in MMR
      const at = POOL.seat(p, st.mmr, ctx.career.rand(`ranked:pool:${p.id}:${pid}`), (e) => poolSeat(state, p, e));
      if (!at) continue;
      const { side, k } = at;
      p.poolSwap = { ...(p.poolSwap || {}), [pid]: { side, k, entry: p[side][k] } };
      p[side][k] = { ...entryInfo(state, w, { key: "p" + pid, kind: "p", id: pid, mmr: st.mmr }), form: 0 };
      p.pool = [...(p.pool || []), pid];
      pool.delete(pid);
      merged++;
      ctx.log.info(`ranked co-op queue: ${f.name || pid} lands in ${p.id} (${R.MODE_KEYS[p.mode]}, ${side === "mates" ? "with" : "against"} the user, MMR ${Math.round(st.mmr)} vs ${Math.round(ref)})`);
    }
    if (!merged) return false;
    saveQuietly();
    for (const pid of p.pool) qTell(pid, "searching", p.mode, "", true);
    ctx.ui.push("party", { kind: "pool" });
    return true;
  }
  /** a friend out of the queue (left it, left the party, went offline): out of the user's match too while it is
   *  only searching (their seat goes back to the queue player who had it) */
  function unpool(state, pid, why) {
    const had = pool.delete(pid);
    if (!isCareer(state)) return had;
    const d = data(state);
    const p = d.pending;
    if (!p || !Array.isArray(p.pool) || !p.pool.includes(pid) || p.found || p.started) return had;
    const sw = p.poolSwap && p.poolSwap[pid];
    if (sw && p[sw.side] && p[sw.side][sw.k] && p[sw.side][sw.k].id === pid) p[sw.side][sw.k] = sw.entry;
    p.pool = p.pool.filter((x) => x !== pid);
    if (p.poolSwap) delete p.poolSwap[pid];
    ctx.log.info(`ranked co-op queue: ${pid} out of ${p.id} (${why}): its seat goes back to the queue`);
    saveQuietly();
    ctx.ui.push("party", { kind: "pool" });
    return true;
  }
  /** the user's match ends before it was played (left the search, called off): its friends search on */
  function backToPool(p, why) {
    for (const pid of (p && p.pool) || []) {
      const f = { mode: p.mode, since: Date.now(), name: "", id: "", deadline: Date.now() + searchMs() };
      pool.set(pid, f);
      qTell(pid, "searching", p.mode, why || "", false);
    }
  }
  /** the friends of a played match: their search is over */
  function poolDone(p, why) {
    for (const pid of (p && p.pool) || []) qTell(pid, "idle", p.mode, why || "done", false);
  }
  ctx.events.on("coop:queue", (ev) =>
    safe("coop queue", () => {
      const state = ctx.game.state();
      const pid = Number(ev && ev.playerId);
      if (!Number.isFinite(pid)) return;
      if (ev.action === "leave") return unpool(state, pid, "left the search");
      const mode = [1, 2, 3].includes(Number(ev.mode)) ? Number(ev.mode) : 2;
      if (!on(state) || !isPlayer(state)) return qTell(pid, "idle", mode, "off");
      const d = data(state);
      if (!W.statsOf(world(state, d), "p" + pid, mode)) return qTell(pid, "idle", mode, "partyMode");
      pool.set(pid, { id: ev.id, name: ev.name || "", mode, since: Date.now(), deadline: Date.now() + searchMs() });
      qTell(pid, "searching", mode, "", false);
      tryMerge(state, d);
    })
  );
  // the queue widens with the wait: look again now and then while somebody searches; who found nobody in time
  // plays their own match
  const poolTimer = setInterval(() => {
    if (!pool.size) return;
    safe("queue tick", () => {
      const state = ctx.game.state();
      if (!isCareer(state) || !on(state)) return;
      const d = data(state);
      tryMerge(state, d);
      poolDue(state, d);
    });
  }, 2000);
  // never what keeps the process alive (tests, the hub's own quit)
  if (poolTimer && typeof poolTimer.unref === "function") poolTimer.unref();

  // ---- a friend's own match: nobody of the career found in time, so the queue gives them one of their own, like
  // anybody's ranked match (players of the world, bots in Rocket League). It is played on the friend's own PC: their
  // hub builds the cars with its own game and hosts it; the result comes back here and counts in this career.
  /** how long a search looks for real people before it takes a match of its own (as the real queue's few seconds) */
  const searchMs = () => (15 + Math.floor(Math.random() * 25)) * 1000;
  /** a club as the friend's game needs it for a bot's car (colours, name, logo): small, no rosters */
  const clubLite = (t) => (t ? { id: t.id, name: t.name, abbrev: t.abbrev, region: t.region, logo: t.logo, colors: t.colors, colorHex: t.colorHex } : null);
  function poolDue(state, d) {
    const now = Date.now();
    // a run that never reported back (the hubs closed for good): gone after a while, nothing counts
    for (const [id, run] of Object.entries(d.qRuns || {})) {
      if (!run || !Array.isArray(run.humans) || now - (Number(run.at) || now) >= 45 * 60 * 1000) {
        delete d.qRuns[id];
        saveQuietly();
        for (const h of (run && run.humans) || []) qTell(h.pid, "idle", run.mode, "timeout");
      }
    }
    // friends who fit each other play together (without the user): one of their games hosts it
    safe("friend groups", () => pairFriends(state, d));
    // who found nobody in time: a match of their own
    for (const [pid, f] of [...pool]) {
      if (!f.deadline || now < f.deadline) continue;
      pool.delete(pid);
      safe("friend match", () => startRun(state, d, [pid], f.mode));
    }
  }
  /** friends of the queue who fit each other (the user is not searching with them): one match of theirs */
  function pairFriends(state, d) {
    if (pool.size < 2) return;
    const s = CO().svc();
    if (!s) return;
    const w = world(state, d);
    const ready = [];
    for (const [pid, f] of pool) {
      const fo = safe("coop friend", () => s.friendOfPlayer(pid), null);
      const st = W.statsOf(w, "p" + pid, f.mode);
      if (fo && fo.online && fo.inParty && fo.game === "ready" && st) ready.push({ pid, mode: f.mode, mmr: st.mmr, since: f.since });
    }
    for (const g of POOL.groups(ready, Date.now())) {
      for (const pid of g) pool.delete(pid);
      startRun(state, d, g, ready.find((x) => x.pid === g[0]).mode);
    }
  }
  /**
   * A match of the queue without the user: one friend alone (against the world, bots in Rocket League) or friends
   * together, on random sides. The first friend's game hosts it (it is blue): their hub makes the bots' cars and runs
   * the lobby; the others join it over a link of the match's own (its key and the addresses from here). Everything
   * between them goes through this hub; the result comes back here and counts in this career for all of them.
   */
  function startRun(state, d, pids, mode) {
    const s = CO().svc();
    if (!s || typeof s.queueMatch !== "function") {
      for (const pid of pids) qTell(pid, "idle", mode, "coopOff");
      return;
    }
    const w = world(state, d);
    const humans = [];
    for (const pid of pids) {
      const fo = safe("coop friend", () => s.friendOfPlayer(pid), null);
      const st = W.statsOf(w, "p" + pid, mode);
      const pl = playerOf(state, pid);
      if (!fo || !fo.online || !fo.inParty || !st || !pl) {
        qTell(pid, "idle", mode, !st ? "partyMode" : "party");
        continue;
      }
      humans.push({ pid, mmr: st.mmr, u: st.u, name: pl.name });
    }
    if (!humans.length) return;
    // a group that lost someone on the way: the others search on
    if (pids.length > 1 && humans.length < 2) {
      for (const h of humans) pool.set(h.pid, { id: "", name: h.name, mode, since: Date.now(), deadline: Date.now() + searchMs() });
      return;
    }
    const seq = (d.me.seq = (Number(d.me.seq) || 0) + 1);
    const id = `rq${seq}`;
    const rand = ctx.career.rand(`ranked:qrun:${state.currentDate}:${seq}`);
    const side = POOL.sides(humans.map((h) => h.pid), mode, rand);
    for (const h of humans) h.team = side[h.pid];
    // the world's players around the humans' level fill the rest: as many on each side as it has room for
    const avg = R.avg(humans.map((h) => h.mmr));
    const host = playerOf(state, humans[0].pid);
    const m = W.makeMatch(w, mode, avg, rand, {
      mates: [],
      opps: [],
      salt: `${state.currentDate}:q${seq}`,
      region: regionOf(state, host),
      regionOf: (e) => (e && e.kind === "p" ? regionOf(state, playerOf(state, e.id)) : null),
      searching: searchingShare(state),
      skip: [...CO().skipKeys(state, d), ...humans.map((h) => "p" + h.pid)],
    });
    const info = (e) => ({ ...entryInfo(state, w, e), form: 0, tier: R.rankOf(e.mmr, mode).i, div: R.rankOf(e.mmr, mode).div });
    const pool0 = [...m.mates, ...m.opps];
    const ai = [[], []];
    for (const t of [0, 1]) {
      const need = mode - humans.filter((h) => h.team === t).length;
      for (let k = 0; k < need && pool0.length; k++) ai[t].push(info(pool0.shift()));
    }
    const run = { id, mode, humans, ai, at: Date.now() };
    d.qRuns = d.qRuns || {};
    d.qRuns[id] = run;
    saveQuietly();
    // the bots, made on the hosting friend's PC by its own game from these (the player, the club, the strength)
    const engine = safe("engine", () => ctx.game.get("main", "engine"), null);
    const diff = engine ? safe("difficulty", () => Object.assign({}, engine.difficultyOf(state), { botSystem: engine.botSystemOf(state).id }), {}) : {};
    const top = topAnchor(state, w, mode);
    const home = teamOf(state, host.teamId) || teamOf(state, state.userTeamId);
    const away = awayClub(state, { id, opps: ai[1] });
    const bots = [];
    ai.forEach((list, team) =>
      list.forEach((e, k) => {
        const want = R.botRatingFor(e.mmr, mode, top, w.top) + (Number(e.form) || 0);
        let pl = e.kind === "p" ? playerOf(state, e.id) : null;
        if (!pl) {
          const gid = e.kind === "r" ? e.id : 2000000 + (W.hash(`${id}:${team}:${k}`) % 900000);
          pl = makeGhost({ id: gid, name: String(e.name || "Player").slice(0, 20), rating: Math.round(R.clamp(want, 40, 99)), age: 21 });
        }
        bots.push({ team, seat: team === 0 ? k + 1 : k, points: Math.round((want - effRating(pl)) * 10) / 10, isHome: team === 0, player: pl, club: clubLite(team === 0 ? home : away) });
      })
    );
    // the match from each friend's side: they are its "me", their side's mates, the other side's players
    const entryOfHuman = (h) => ({ kind: "p", key: "p" + h.pid, id: h.pid, name: h.name, mmr: h.mmr, tier: R.rankOf(h.mmr, mode).i, div: R.rankOf(h.mmr, mode).div, form: 0 });
    const viewFor = (h) => {
      const mine = [...humans.filter((x) => x !== h && x.team === h.team).map(entryOfHuman), ...ai[h.team]];
      const theirs = [...humans.filter((x) => x.team !== h.team).map(entryOfHuman), ...ai[1 - h.team]];
      const a = R.avg([h.mmr, ...mine.map((e) => e.mmr)]);
      const b = R.avg(theirs.map((e) => e.mmr));
      const u = h.u == null ? 1 : h.u;
      return { mode, me: entryOfHuman(h), mates: mine, opps: theirs, chance: Math.round(R.expected(a, b, mode) * 100), winGain: R.delta(a, b, true, u, mode, kMul(state)), lossCost: R.delta(a, b, false, u, mode, kMul(state)), wait: 0, autoStart: 0 };
    };
    // a link of the match's own between the server and each joiner: an id and a key of its own (the friends are
    // paired with this hub only, not with each other); the coop plugin adds the addresses it knows
    const crypto = require("crypto");
    const server = humans[0];
    const links = {};
    for (const h of humans) if (h !== server) links[h.pid] = { id: crypto.randomBytes(6).toString("hex"), key: crypto.randomBytes(32).toString("hex") };
    const names = humans.map((h) => h.name).join(", ");
    ctx.log.info(
      humans.length > 1
        ? `ranked co-op queue: ${names} found each other: ${R.MODE_KEYS[mode]} ${id} without the user, hosted by ${server.name}`
        : `ranked co-op queue: ${server.name} found nobody of the career in time: their own ${R.MODE_KEYS[mode]} ${id} on their PC (MMR ${Math.round(server.mmr)})`
    );
    for (const h of humans) {
      const duel =
        humans.length < 2
          ? null
          : h === server
          ? { role: "host", peers: humans.filter((x) => x !== h).map((x) => ({ pid: x.pid, name: x.name, team: x.team, link: links[x.pid].id, key: links[x.pid].key })) }
          : { role: "join", link: links[h.pid].id, key: links[h.pid].key, team: h.team, server: server.pid };
      safe("queue match", () => s.queueMatch(h.pid, { match: id, mode, seconds: 300, diff, bots: h === server ? bots : [], view: viewFor(h), duel }));
    }
  }
  /** a run counted: MMR for each friend in it and the world players, their result screens (each from their side) */
  function runResult(state, d, run, b) {
    const w = world(state, d);
    const sideMmr = (t) => R.avg([...run.humans.filter((h) => h.team === t).map((h) => h.mmr), ...run.ai[t].map((e) => e.mmr)]);
    const blue = sideMmr(0);
    const orange = sideMmr(1);
    const blueWon = !!b.won;
    const move = (key, kind, id, side, other, win) => {
      const st = W.statsOf(w, key, run.mode);
      if (!st) return null;
      const dd = R.delta(side, other, win, st.u, run.mode, kMul(state));
      const row = kind === "p" ? w.pros[id] : W.findRandom(w, id);
      if (row) W.setMode(row, kind === "p" ? 0 : W.RND_HEAD, run.mode, { mmr: st.mmr + dd, u: R.afterGame(st.u), peak: Math.max(st.peak, st.mmr + dd), prev: st.prev, games: st.games + 1 });
      return st.mmr;
    };
    const before = {};
    for (const h of run.humans) before[h.pid] = move("p" + h.pid, "p", h.pid, h.team === 0 ? blue : orange, h.team === 0 ? orange : blue, h.team === 0 ? blueWon : !blueWon) || h.mmr;
    run.ai.forEach((list, t) => list.forEach((e) => (e.kind === "p" || e.kind === "r" ? move(e.key, e.kind, e.id, t === 0 ? blue : orange, t === 0 ? orange : blue, t === 0 ? blueWon : !blueWon) : null)));
    commit(d, w);
    // the lines: the server's own, the other friends' (by pid), the bots'
    const lineOf = (h) => (h === run.humans[0] ? b.me : (b.friends || {})[h.pid] || null);
    const humanLines = run.humans.map((h) => ({ pid: h.pid, line: lineOf(h) ? { ...lineOf(h), name: h.name, team: h.team } : { name: h.name, team: h.team, goals: 0, assists: 0, saves: 0, shots: 0, score: 0 } }));
    const bots = Array.isArray(b.bots) ? b.bots : [];
    const s = CO().svc();
    for (const h of run.humans) {
      const after = (W.statsOf(w, "p" + h.pid, run.mode) || {}).mmr || before[h.pid];
      const rk = R.rankOf(after, run.mode);
      const flip = h.team === 1;
      const lines = [...humanLines.map((x) => ({ ...x.line, you: x.pid === h.pid })), ...bots.map((x) => ({ ...x, you: false }))].map((l) => ({ ...l, team: flip ? 1 - l.team : l.team })).sort((a, c) => a.team - c.team);
      const score = Array.isArray(b.score) ? (flip ? [b.score[1], b.score[0]] : b.score) : [0, 0];
      if (s && typeof s.sendResult === "function") {
        safe("queue result", () =>
          s.sendResult(h.pid, { match: run.id, mode: run.mode, won: flip ? !blueWon : blueWon, score, ot: !!b.ot, mmr: { before: Math.round(before[h.pid]), after: Math.round(after), delta: Math.round(after - before[h.pid]), tier: rk.i, div: rk.div, placed: true }, lines, teamMmr: Math.round(flip ? orange : blue), oppMmr: Math.round(flip ? blue : orange) })
        );
      }
      qTell(h.pid, "idle", run.mode, "done");
    }
    ctx.log.info(`ranked co-op queue: ${run.id} counted: ${blueWon ? "blue" : "orange"} won ${b.score[0]}-${b.score[1]} (${run.humans.map((h) => `${h.name} ${h.team === 0 ? "blue" : "orange"}`).join(", ")})`);
    delete d.qRuns[run.id];
    saveQuietly();
  }
  ctx.events.on("coop:queue-run", (ev) =>
    safe("coop queue run", () => {
      const state = ctx.game.state();
      if (!isCareer(state)) return;
      const d = data(state);
      const pid = Number(ev && ev.playerId);
      const run = (d.qRuns || {})[ev.match] || null;
      if (!run || !run.humans.some((h) => h.pid === pid)) return;
      const s = CO().svc();
      const server = run.humans[0];
      const others = run.humans.filter((h) => h !== server);
      if (ev.kind === "result" && pid === server.pid) return runResult(state, d, run, ev);
      if (ev.kind === "join" && pid === server.pid) {
        // the server's lobby is open: the others join it now
        for (const h of others) safe("queue go", () => s.queueGo(h.pid, { match: run.id }));
        return;
      }
      if ((ev.kind === "joined" || ev.kind === "failed") && pid !== server.pid) {
        // a joiner in (or not): the server hears it (its start waits for everyone)
        safe("queue peer", () => s.queuePeer(server.pid, { match: run.id, pid, name: ev.name || "", joined: ev.kind === "joined", why: ev.why || "" }));
        if (ev.kind === "joined") return;
      }
      if (ev.kind === "failed") {
        ctx.log.info(`ranked co-op queue: ${run.id} was not played (${ev.why || "?"}): no MMR change`);
        delete d.qRuns[run.id];
        saveQuietly();
        for (const h of run.humans) {
          if (h.pid !== server.pid) safe("queue go", () => s.queueGo(h.pid, { match: run.id, stop: true }));
          qTell(h.pid, "idle", run.mode, ev.why || "failed");
        }
      }
    })
  );
  ctx.events.on("coop:stage", (ev) =>
    safe("coop stage", () => {
      const state = ctx.game.state();
      if (!isCareer(state)) return;
      const p = data(state).pending;
      if (!p || !p.coop || p.id !== ev.match) return;
      p.coop.stage = ev.stage;
      p.coop.msg = ev.msg || "";
      ctx.ui.push("coopStage", { id: p.id, stage: ev.stage, msg: ev.msg || "" });
    })
  );
  // a co-op match that was on ended without a result (Rocket League closed, the host left): nothing counts
  ctx.events.on("coop:failed", (ev) =>
    safe("coop failed", () => {
      const state = ctx.game.state();
      if (!isCareer(state)) return;
      const p = data(state).pending;
      if (p && p.coop && p.id === ev.match && p.started && p.coop.stage === "playing") coopStarted(p.id, { ok: false, why: ev.why });
    })
  );
  /** is this save our life in that friend's career (plugin together)? Then their world is this one, and it always counts */
  const livesWith = (state, pair) => {
    const t = (((state.rlcCore || {}).plugins || {}).together || {}).data;
    return !!t && t.role === "member" && (pair == null || t.link === pair);
  };
  // a friend in someone's co-op party: the host counted the game in their career; it counts in our own save as well
  // (Wingzxyy: "MMR only affecting host, not the party's MMR in their own save"). Our own MMR moves by our own rules:
  // our MMR against the match's sides as the host saw them.
  ctx.events.on("coop:friend-result", (ev) =>
    safe("coop friend result", () => {
      const state = ctx.game.state();
      if (!isCareer(state) || !isPlayer(state) || !ev || !ev.match) return;
      if (ev.kind === "career") return; // a career match together: the host's career counts it, not ranked
      const d = data(state);
      if (!d.me.start) return; // ranked not begun in this career: nothing to move
      // two worlds kept apart (setting "friendGames", PaLeRider): the host's career has our MMR there, ours stays
      if (setting("friendGames", state) === false && !livesWith(state, ev.pair)) return;
      d.me.coopSeen = Array.isArray(d.me.coopSeen) ? d.me.coopSeen : [];
      // the same result twice (link and relay): once. Not by the match's number alone: every career of a host counts its
      // matches from 1, and after they began a new one no game together counted here any more (PaLeRider)
      const seen = [ev.match, ev.host || "", ev.won ? 1 : 0, (ev.score || []).join("-"), ev.teamMmr | 0, ev.oppMmr | 0, ev.mmr ? ev.mmr.before : "", (ev.lines || []).map((/** @type {any} */ l) => l.score | 0).join(",")].join("|");
      if (d.me.coopSeen.includes(seen)) return;
      d.me.coopSeen = [seen, ...d.me.coopSeen].slice(0, 30);
      const mode = Number(ev.mode) === 3 ? 3 : 2;
      const mm = W.userMode(d.me, mode);
      const teamMmr = ev.teamMmr > 0 ? W.sideMmr(mm.mmr, ev.teamMmr) : mm.mmr;
      const oppMmr = ev.oppMmr > 0 ? ev.oppMmr : mm.mmr;
      const out = W.applyUserGame(d.me, mode, { won: !!ev.won, teamMmr, oppMmr, placements: placements(state), air: null, streak: streakLevel(state), rewardWins: rewardWins(state) });
      ctx.log.info(`ranked co-op (with ${ev.host || "a friend"}): ${R.MODE_KEYS[mode]} ${ev.won ? "won" : "lost"}, your own MMR ${out.before} -> ${out.after} (${out.delta >= 0 ? "+" : ""}${out.delta})`);
      saveQuietly();
    })
  );
  ctx.events.on("coop:result", (ev) =>
    safe("coop result", () => {
      const state = ctx.game.state();
      // ranked's own matches only (rk…); a career match together is the coop plugin's (career-play.js)
      if (!ev || !/^rk/.test(String(ev.match || ""))) return;
      if (isCareer(state)) finishCoop(state, ev);
    })
  );
  ctx.events.on("game:career-loaded", ({ state }) =>
    safe("load", () => {
      ghosts.clear();
      if (!isCareer(state)) return;
      const d = data(state);
      // left over from a session that ended before the save (an old save): cleaned up, and saved so
      const cleaned = purge(state, d);
      // A previous launch failed, but the restored solo queue is ready to play.
      const queued = d.pending;
      if (queued && queued.failed && queued.found && !queued.started && !queued.coop && queued.fixtureId == null && state.pendingMatch == null) {
        queued.failed = false;
      }
      if (d.ffOpen != null || d.holdOpen != null) clearForfeit(d, "left over");
      // a co-op match the hub was starting or playing when it closed: it did not happen (start it again)
      if (d.pending && d.pending.coop && d.pending.started) {
        d.pending.started = false;
        d.pending.failed = true;
        d.pending.coop.why = "closed";
      }
      // one that was only queued or found: the hub closed, the party is not together any more, it is gone
      // (nothing counts), like a Rocket League match you never got into after a restart
      if (d.pending && !d.pending.started && isCoopMatch(state, d.pending)) {
        ctx.log.info(`ranked co-op: ${d.pending.id} was not on when the hub closed: gone, no MMR change`);
        d.pending = null;
      }
      // a co-op friend still in the party: after a restart the hub's live party is empty (the friend's hub was told
      // it is closed, or is told when it comes online), so the friend leaves ranked's party too, like a Rocket League
      // party after a game restart. Before, the screen said "queuing with your friend", the friend saw nothing and
      // every search failed (Wingzxyy's report) until the user left the party and invited again.
      for (const pid of CO().coopMates(state, d)) {
        dropMate(state, d, pid, "coop");
        ctx.log.info(`ranked co-op: ${(playerOf(state, pid) || {}).name || pid} left the party with the restart (invite again)`);
      }
      if (cleaned) {
        ctx.log.info(`ranked: ${cleaned} left-over ranked fixture(s) removed from the loaded career`);
        // a moment later: the game finishes loading first
        const t = setTimeout(() => safe("save", () => ctx.game.state() === state && saveQuietly()), 1500);
        if (t && typeof t.unref === "function") t.unref();
      }
      if (on(state)) {
        const w = world(state, d);
        syncWorldPros(state, w);
        commit(d, w);
      }
    })
  );
  ctx.events.on("game:career-closed", () => {
    uninstallLive();
    if (ffWait) clearTimeout(ffWait.timer);
    ffWait = null;
  });
  // the plugin: a bot team gave up (car-presets passes the plugin's event on)
  ctx.events.on("bm:forfeit", (ev) =>
    safe("forfeit", () => {
      const rep = F.readReport({ ev: "forfeit", ...(ev || {}) });
      if (!rep || rep.match == null) return;
      ffReports.set(rep.match, rep);
      ctx.log.info(`ranked: forfeit report for fixture ${rep.match} (${rep.team}, ${(rep.score || []).join(":")}, ${rep.elapsed} s)`);
      if (ffWait && ffWait.fid === rep.match) {
        clearTimeout(ffWait.timer);
        const ok = ffWait.ok;
        ffWait = null;
        settleOpen(ctx.game.state(), ok);
      } else if (ffDone && ffDone.fid === rep.match && !ffDone.forfeit) lateForfeit(rep);
    })
  );
  // ---- profile pictures and player banners of their own (profiles.js) ----
  const profiles = makeProfiles({
    photos: () => {
      const file = mainFn("bmDataFile");
      return (file && file("photos")) || null;
    },
    keep: () => path.join(ctx.filesDir, "pictures"),
    assets: path.join(__dirname, "..", "..", "assets"),
    log: ctx.log,
    image: (file) => {
      const { nativeImage } = require("electron");
      const img = nativeImage && nativeImage.createFromPath ? nativeImage.createFromPath(file) : null;
      return img && !img.isEmpty() ? img.resize({ width: 128, height: 128, quality: "best" }).toPNG() : null;
    },
    banners: drawBanners,
  });
  /** the banners as the game draws them (its setup/cardbanner.js: size, letters, colours), on backgrounds of our own */
  async function drawBanners(specs) {
    let page = null;
    try {
      const card = ctx.game.get("main", "require")("./setup/cardbanner");
      const { BrowserWindow } = require("electron");
      if (!card || typeof card.drawAll !== "function" || !card.LAYOUT || !BrowserWindow) return [];
      let bug = 0;
      try {
        const size = fs.readFileSync(mainFn("bmDataFile")("scorebug/size.txt"), "utf8").trim().split(/\s+/).map(Number);
        bug = size[1] || size[0] || 0;
      } catch (e) {
        /* the interface's size is not known yet: the normal one */
      }
      const o = {
        base: "data:image/png;base64," + fs.readFileSync(card.BG_FILE).toString("base64"),
        looks: specs.map((s) => s.look),
        specs: specs.map((s) => ({ name: s.name, title: s.title })),
        zoom: card.zoomFor(bug),
        layout: card.LAYOUT,
      };
      page = new BrowserWindow({ width: 400, height: 100, show: false, frame: false, webPreferences: { offscreen: true, sandbox: true, contextIsolation: true } });
      await page.loadURL("about:blank");
      const out = await page.webContents.executeJavaScript(`(async () => {
        const o = ${JSON.stringify(o)}, all = ${card.drawAll.toString()}, backs = await (${makeProfiles.drawBacks.toString()})({ base: o.base, looks: o.looks, W: o.layout.W, H: o.layout.H });
        const out = [];
        for (let i = 0; i < o.specs.length; i++) out.push((await all({ bg: backs[i], specs: [o.specs[i]], zoom: o.zoom, layout: o.layout }))[0]);
        return out;
      })()`);
      return out.map((x) => {
        const m = /^data:image\/png;base64,(.+)$/.exec(String(x || ""));
        return m ? Buffer.from(m[1], "base64") : null;
      });
    } catch (e) {
      ctx.log.warn("ranked: the player banners could not be drawn:", e);
      return [];
    } finally {
      if (page && !page.isDestroyed()) page.destroy();
    }
  }
  safe("profiles", () => profiles.restore(), null); // the hub ended during a match
  ctx.events.on("game:match-starting", ({ state, args }) =>
    safe("profiles", () => {
      const fid = Array.isArray(args) ? Number(args[0]) : NaN;
      const fx = isCareer(state) ? (state.fixtures || []).find((f) => f && f.id === fid) : null;
      const p = fx && fx.rlcRanked ? data(state).pending : null;
      const pid = gamePid();
      if (!p || p.fixtureId !== fid || ctx.settings.get("profilePictures") === false) {
        profiles.restore();
        // the faces again: also for whoever had a profile picture in a ranked match before
        anew = profiles.seen(pid, playersOf(state, fx).map((name) => ({ name, kind: "face" })));
        return;
      }
      const clans = clanMatch(state, p);
      const portrait = ctx.services.has("career-portrait") ? ctx.services.get("career-portrait") : null;
      const titles = ctx.services.has("titles") ? ctx.services.get("titles") : null;
      const ids = [].concat(...Object.values(fx.lineups || {}));
      const looks = safe("profile titles", () => new Map(titles.looks(titles.linesFor(ids)).map((t) => [t.key, t])), new Map());
      const one = (e, side, k) => {
        const t = titles && looks.get(titles.keyOf(e.name));
        return {
          name: (clans && clans[side].gameNames[k]) || gameNameOf(e),
          own: !!(portrait && portrait.forPlayer(e.name)),
          title: makeProfiles.titleOf(t),
        };
      };
      // (a friend's player keeps what they have)
      const people = [...p.mates.map((e, k) => [e, "blue", k + 1]), ...p.opps.map((e, k) => [e, "orange", k])].filter(([e]) => !e.coop).map(([e, side, k]) => one(e, side, k));
      anew = profiles.seen(pid, people.map((x) => ({ name: x.name, kind: x.own ? "face" : "profile" })));
      wearing = profiles.wear(people).then(
        (n) => void (n && ctx.log.info(`ranked: ${n} profile picture(s) and the player banners for this match`)),
        (e) => ctx.log.warn("ranked: profile pictures:", e)
      );
    })
  );
  /** Rocket League's process while our plugin answers from it, else 0 */
  const gamePid = () => {
    const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    const st = bm && typeof bm.status === "function" ? safe("bm status", () => bm.status(), null) : null;
    return st && st.alive ? Number(st.pid) || 0 : 0;
  };
  /** the names of everybody in a match as Rocket League has them (its line-ups, else both squads) */
  function playersOf(state, fx) {
    if (!fx || !Array.isArray(state.players)) return [];
    const squads = [fx.homeId, fx.awayId].map((id) => (state.teams || []).find((t) => t && t.id === id)).flatMap((t) => (t && t.playerIds) || []);
    const ids = new Set([].concat(...Object.values(fx.lineups || {}), squads));
    return state.players.filter((x) => x && ids.has(x.id)).map((x) => gameNameOf({ kind: "p", id: x.id, name: x.name }));
  }
  let anew = false; // RL Career Hub's plugin still has another picture of somebody in this match
  let wearing = Promise.resolve();
  /** before the match goes to Rocket League: its pictures are written, and the plugin shows them */
  async function freshPictures() {
    if (!anew) return;
    anew = false;
    await Promise.race([wearing, new Promise((r) => setTimeout(r, 4000))]);
    if (!gamePid() || !bmSend({ cmd: "hub-pictures" })) return;
    ctx.log.info("ranked: somebody in this match has another picture than before: RL Career Hub's plugin loads its pictures anew");
    await new Promise((r) => setTimeout(r, PICTURES_MS));
  }
  const PICTURES_MS = process.env.NODE_TEST_CONTEXT ? 1 : 1500;
  // both ways into Rocket League, before the game tells its plugin about the match
  for (const name of ["playMatchRlbot", "prepareCareerLaunch"])
    if (mainFn(name))
      ctx.hooks.around("main:" + name, async (/** @type {Function} */ next, /** @type {any[]} */ ...args) => {
        try {
          await freshPictures();
        } catch (e) {
          ctx.log.warn("ranked: fresh pictures:", e);
        }
        return next(...args);
      });
  // another match starts: a ranked profile still open goes (career-settings sends the profile of every other match)
  ctx.events.on("game:match-starting", ({ state, args }) =>
    safe("forfeit", () => {
      if (!isCareer(state)) return;
      const d = data(state);
      const fid = Array.isArray(args) ? Number(args[0]) : NaN;
      if ((d.ffOpen != null && d.ffOpen !== fid) || (d.holdOpen != null && d.holdOpen !== fid)) clearForfeit(d, "another match starts");
    })
  );
  /** the report came after the result was applied: the result becomes a forfeit win afterwards (texts only) */
  function lateForfeit(rep) {
    const state = ctx.game.state();
    if (!isCareer(state)) return;
    if (rep.team === "blue" && !ffDone.won) {
      // the user gave up: a loss as the game recorded it, only marked as a forfeit
      const d = data(state);
      const entry = (d.me.log || []).find((e) => e && e.id === ffDone.logId);
      const forfeit = { team: "blue", mine: true, names: [], votes: 1, elapsed: rep.elapsed, score: rep.score };
      if (entry) entry.ffMine = true;
      if (d.last && d.last.fixtureId === ffDone.fid) d.last.forfeit = forfeit;
      ffDone.forfeit = true;
      ctx.log.info(`ranked: you forfeited fixture ${ffDone.fid} (the report came after the result)`);
      ctx.ui.push("forfeit", { fixtureId: ffDone.fid, forfeit });
      return;
    }
    if (rep.team !== "orange" || !ffDone.won) return;
    const d = data(state);
    const entry = (d.me.log || []).find((e) => e && e.id === ffDone.logId);
    const votes = entry ? (entry.opps || []).length || 1 : 1;
    const forfeit = { team: "orange", names: entry ? entry.opps.map((o) => o.name) : [], votes, elapsed: rep.elapsed, score: rep.score };
    if (entry) entry.ff = votes;
    if (d.last && d.last.fixtureId === ffDone.fid) d.last.forfeit = forfeit;
    ffDone.forfeit = true;
    ctx.log.info(`ranked: fixture ${ffDone.fid} was won by forfeit (${votes}/${votes}), the report came after the result`);
    ctx.ui.push("forfeit", { fixtureId: ffDone.fid, forfeit });
  }
  /**
   * A match that ended by a forfeit while the game recorded no result (or the user went back to the menu before
   * it did): it counts with the plugin's report, a win when the opponents gave up, a loss when the user did.
   * Returns true when it was counted.
   */
  function countReport(state, d, fx) {
    const rep = fx ? ffReports.get(fx.id) : null;
    if (!rep || !rep.score || (rep.team !== "orange" && rep.team !== "blue")) return false;
    if (!d.pending || d.pending.abort || d.pending.fixtureId !== fx.id || fx.played) return false;
    ctx.log.info(`ranked: ${rep.team === "blue" ? "you forfeited" : "the opponents forfeited"} and the game recorded no result: counted from the plugin's report (fixture ${fx.id})`);
    fx.played = true;
    finishLive(state, fx, rep);
    safe("save", () => ctx.game.save());
    return true;
  }
  /** a ranked match ended without a result of the game: a forfeit (counts from the report), a cancel or a failure */
  function settleOpen(state, ok) {
    if (!isCareer(state) || state.pendingMatch != null) return;
    const d = data(state);
    const open = rankedFixtures(state).filter((f) => !f.played);
    // a scrim that did not finish: it stays planned for today, it can be started again or simulated
    if (open.length && open[0].rlcRanked.scrim != null) {
      const s = scrimsOf(d).next;
      if (s && s.fixtureId === open[0].id) s.fixtureId = null;
      purge(state, d);
      ctx.ui.push("scrimFailed", { ok: ok !== false });
      return;
    }
    // the plugin ended the match by a forfeit and the game recorded nothing: it counts with the report's score
    if (open.length && countReport(state, d, open[0])) return;
    if (open.length) {
      const cancelled = !!(d.pending && d.pending.abort);
      purge(state, d);
      ctx.ui.push(cancelled ? "cancelled" : "failed", { ok: ok !== false });
    }
  }
  ctx.events.on("game:match-finished", ({ state, ok }) =>
    safe("match", () => {
      if (!isCareer(state) || state.pendingMatch != null) return;
      const d = data(state);
      const open = rankedFixtures(state).filter((f) => !f.played);
      // a forfeit profile was out and no report yet: car-presets may still be on its way with it (a short wait)
      if (open.length && d.pending && !d.pending.abort && d.pending.fixtureId === open[0].id && d.ffOpen === open[0].id && !ffReports.has(open[0].id)) {
        if (ffWait) clearTimeout(ffWait.timer);
        const fid = open[0].id;
        ffWait = {
          fid,
          ok,
          timer: setTimeout(() => {
            ffWait = null;
            safe("match", () => settleOpen(ctx.game.state(), ok));
          }, FF_WAIT_MS),
        };
        if (ffWait.timer && typeof ffWait.timer.unref === "function") ffWait.timer.unref();
        return;
      }
      settleOpen(state, ok);
    })
  );
  // the day must never stop for a ranked fixture left behind
  if (ctx.hooks.has("engine:advance")) {
    ctx.hooks.before("engine:advance", (state) => safe("purge", () => (isCareer(state) && rankedFixtures(state).length ? purge(state, data(state)) : 0)));
  }

  // the unknown players of a running ranked match exist in the window too (a copy of the list, never the save's)
  ctx.events.on("game:snapshot", ({ state, snapshot, core }) =>
    safe("snapshot", () => {
      if (!isCareer(state)) return;
      if (snapshot && snapshot.career && rankedFixtures(state).length) {
        const extra = [];
        for (const fx of rankedFixtures(state)) for (const g of fx.rlcRanked.ghosts || []) extra.push(ghostOf(state, g.id) || makeGhost(g));
        if (extra.length && Array.isArray(snapshot.career.players)) snapshot.career.players = snapshot.career.players.concat(extra);
        // a played ranked fixture is not the window's business (no full-time screen of the game for it: ours
        // comes instead); snapshot.career is a copy of the state's top level, the save keeps its list
        if (Array.isArray(snapshot.career.fixtures) && rankedFixtures(state).some((f) => f.played))
          snapshot.career.fixtures = snapshot.career.fixtures.filter((f) => !(isRanked(f) && f.played));
      }
      if (core && on(state)) core.plugins[ctx.id] = compact(state);
    })
  );

  ctx.settings.onChange(({ key }) => {
    if (key === "worldSize") {
      const s = ctx.game.state();
      if (on(s)) safe("resize", () => {
        const d = data(s);
        const w = world(s, d);
        if (resize(s, d, w)) commit(d, w);
      });
    }
    // the pages show the ladder without (or with) the free agents at once
    if (key === "freeAgents") safe("push", () => ctx.ui.push("party", { kind: "settings" }));
  });

  // ------------------------------------------------------------------ the window

  function modeSummary(state, d, w, mode) {
    const m = d.me.modes[mode];
    const pl = R.placement(m ? m.placed : 0, placements(state));
    if (!m || m.mmr == null) return { mode, mmr: null, placement: pl };
    const r = R.rankOf(m.mmr, mode);
    const pos = pl.done ? userPosition(state, d, w, mode, null) : null;
    const region = regionOf(state, userOf(state));
    return {
      mode,
      mmr: m.mmr,
      tier: r.i,
      div: r.div,
      next: r.hi,
      lo: r.lo,
      peak: m.peak,
      peakRank: pl.done ? peakRank(m.peak, mode) : null,
      w: m.w,
      l: m.l,
      streak: m.streak,
      bonus: W.nextStreakBonus(d.me, mode, placements(state), streakLevel(state)),
      placement: pl,
      pos,
      regionPos: pl.done ? userPosition(state, d, w, mode, region) : null,
      region,
      form: W.form(m.hist),
      u: Math.round((m.u || 0) * 100),
    };
  }

  function view(state) {
    const d = data(state);
    purge(state, d);
    const w = world(state, d);
    const u = userOf(state);
    const player = !!u;
    const c = u ? ctx.career.peekCondition(u) : null;
    const modes = {};
    if (player) for (const mode of R.MODES) modes[mode] = modeSummary(state, d, w, mode);
    const rl = {};
    for (const mode of R.MODES) rl[mode] = rlStatus(state, mode);
    const today = d.me.today && d.me.today.date === state.currentDate ? d.me.today : { games: 0, sims: 0, real: 0 };
    return {
      today: state.currentDate,
      season: state.season,
      ranked: seasonView(state, d, w),
      career: player ? "player" : "manager",
      started: !!d.me.start,
      starts: player ? R.MODES.reduce((o, mode) => ((o[mode] = suggestedStart(state, mode)), o), {}) : null,
      modes,
      rl,
      games: today.games,
      sims: today.sims,
      simCap: simCap(state),
      limit: grindLimit(state),
      fatigue: c ? Math.round(c.fatigue) : null,
      mind: c ? Math.round(c.mind) : null,
      warn: c ? (c.fatigue >= 80 ? "burnout" : c.fatigue >= 65 || today.games >= grindLimit(state) ? "tired" : null) : null,
      pending: pendingView(state, d),
      // the match in Rocket League right now (the game's pendingMatch is our fixture)
      live: !!(d.pending && d.pending.started && d.pending.fixtureId != null && state.pendingMatch === d.pending.fixtureId),
      last: d.last && !d.last.seen ? d.last : null,
      log: d.me.log.slice(0, 12),
      invites: d.me.invites.map((x) => ({ ...x, name: (playerOf(state, x.pid) || {}).name || "?" })),
      clanPlayer: player && clanService() ? clanName(state,userOf(state) || {}) : null,
      party: partyView(state, d),
      parties: setting("parties", state) !== false,
      // co-op friends of this career (they are invited without the daily count)
      coopFriends: CO().svc() ? (safe("coop friends", () => CO().svc().friends(), []) || []).length : 0,
      // in a friend's party: their search, their numbers (the host's career is the one truth)
      coopFriend: friendParty(),
      // our own co-op party for the career's matches (invited from the Co-op panel): shown in the bar too
      coopHost: (() => {
        const sv = CO().svc();
        const cv = sv && typeof sv.view === "function" ? safe("coop view", () => sv.view(), null) : null;
        const inIt = cv && Array.isArray(cv.mates) ? cv.mates.filter((m) => m.inParty) : [];
        return inIt.length ? { kind: (cv.hostParty && cv.hostParty.kind) || "career", phase: (cv.hostParty && cv.hostParty.phase) || "idle", mates: inIt.map((m) => ({ name: m.name, game: m.game, online: m.online })) } : null;
      })(),
      scrims: scrimsOn(state)
        ? (() => {
            const sc = scrimsOf(d);
            return { on: true, offers: sc.offers.map((o) => scrimView(state, o)), next: scrimView(state, sc.next), log: sc.log.slice(0, 3), live: !!(sc.next && sc.next.fixtureId != null && state.pendingMatch === sc.next.fixtureId) };
          })()
        : { on: false, offers: [], next: null, log: [] },
      asks: { left: Math.max(0, asksPerDay(state) - (d.me.asked && d.me.asked.date === state.currentDate ? d.me.asked.n : 0)), of: asksPerDay(state) },
      seasons: d.me.seasons.slice(0, 6),
      rewards: d.me.rewards.slice(0, 12),
      signings: d.orgs.log.slice(0, 5),
      placements: placements(state),
      effects: effects(state),
      world: { pros: Object.keys(w.pros).length, randoms: w.rnd.length, size: w.size },
    };
  }

  function rowOf(state, w, e, pos, regionOf2) {
    const info = entryInfo(state, w, e) || {};
    const r = R.rankOf(e.mmr, Number(e.mode) || 2);
    let fa = false;
    if (e.kind === "p") fa = !info.org;
    else if (e.kind === "r") fa = !noFree(state);
    const p = e.kind === "p" ? playerOf(state, e.id) : null;
    return {
      pos,
      key: e.key,
      kind: e.kind,
      id: e.id,
      name: e.kind === "u" ? clanName(state,userOf(state) || {}) : p ? clanName(state,p) : info.name,
      org: e.kind === "u" ? ((teamOf(state, state.userTeamId) || {}).abbrev || null) : info.org,
      orgName: e.kind === "u" ? ((teamOf(state, state.userTeamId) || {}).name || null) : info.orgName || null,
      fa: e.kind === "u" ? !teamOf(state, state.userTeamId) : fa,
      region: regionOf2(e),
      mmr: e.mmr,
      tier: r.i,
      div: r.div,
      trend: e.trend || 0,
      rating: p ? Number(p.rating) || null : null,
      known: e.kind === "p" ? (p && (p.followers || 0) >= 15000) || false : false,
      crew: e.kind === "p" ? crewOf(e.id) : null,
      real: e.kind === "r" && W.isReal(w, e.id),
      friend: isCoop(p),
    };
  }

  /**
   * The co-op friends on a leaderboard. A friend with a player in this career is on the ladder already; one who plays a
   * career of their own (the host, seen from a friend's hub: ale's report) is not in this world at all: their row has
   * the MMR of their own career. It takes nobody's place, so every other position stays as the rest of ranked has it.
   */
  function friendRows(state, w, list, mode, region, reg) {
    const sorted = list.map((e) => e.mmr);
    const posOf = (mmr, own) => {
      const all = own ? sorted.filter((x, i) => i !== sorted.indexOf(mmr)) : sorted;
      return R.position(mmr, all, mode, { dense: W.denseOf(w), top: w.top, share: region ? W.REGION_SHARE[region] || 0.1 : 1 });
    };
    const here = list.filter((e) => e.kind === "p" && CO().isCoopId(state, e.id)).map((e) => rowOf(state, w, e, posOf(e.mmr, true), reg));
    const away = CO()
      .linked()
      .filter((f) => f.modes[mode] && (!region || f.region === region))
      .map((f) => {
        const r = R.rankOf(f.modes[mode].mmr, mode);
        return { pos: posOf(f.modes[mode].mmr), key: "f" + f.id, kind: "f", id: f.id, name: f.name, org: f.org || null, orgName: null, fa: !f.org, region: f.region, mmr: f.modes[mode].mmr, tier: r.i, div: r.div, trend: 0, rating: null, known: false, crew: null, real: false, friend: true };
      });
    return [...here, ...away].sort((a, b) => b.mmr - a.mmr);
  }

  /** a leaderboard: { mode, region, filter: all|fa|pros|unknown|friends, limit } */
  function leaderboard(state, q) {
    const d = data(state);
    const w = world(state, d);
    const mode = R.MODES.includes(Number(q && q.mode)) ? Number(q.mode) : 2;
    const region = q && W.REGIONS.includes(q.region) ? q.region : null;
    const freeAgents = !noFree(state);
    const asked = ["fa", "pros", "unknown", "friends"].includes(q && q.filter) ? q.filter : "all";
    const filter = !freeAgents && (asked === "fa" || asked === "unknown") ? "all" : asked;
    const limit = R.clamp(Number(q && q.limit) || 100, 10, 200);
    const showRandoms = setting("showRandoms", state) !== false;
    const reg = regionMap(state, w);
    const userE = isPlayer(state) ? userLadderEntry(state, d, mode) : null;
    let list = W.ladder(w, mode, { extra: userE ? [userE] : [] }).map((e) => ({ ...e, mode }));
    // the real players of the user's list stay visible even with the unknown ones hidden
    if (!showRandoms) list = list.filter((e) => e.kind !== "r" || W.isReal(w, e.id));
    if (region) list = list.filter((e) => reg(e) === region);
    // positions on the full (region) ladder; the filters only hide rows
    const ranked = list.map((e, i) => ({ e, pos: i + 1 }));
    let rows = ranked;
    if (filter === "fa") rows = ranked.filter(({ e }) => e.kind === "r" || (e.kind === "p" && (playerOf(state, e.id) || {}).teamId === -1));
    else if (filter === "pros") rows = ranked.filter(({ e }) => e.kind === "p" || e.kind === "u");
    else if (filter === "unknown") rows = ranked.filter(({ e }) => e.kind === "r");
    let out = rows.slice(0, limit).map(({ e, pos }) => rowOf(state, w, e, pos, reg));
    let mine = null;
    if (userE) {
      const sorted = list.filter((e) => e.kind !== "u").map((e) => e.mmr);
      const pos = R.position(userE.mmr, sorted, mode, { dense: W.denseOf(w), top: w.top, share: region ? W.REGION_SHARE[region] || 0.1 : 1 });
      const r = R.rankOf(userE.mmr, mode);
      mine = { pos, mmr: userE.mmr, tier: r.i, div: r.div, inList: out.some((x) => x.kind === "u") };
      if (!mine.inList) {
        // the players around the user, when he is inside the world
        const i = list.findIndex((e) => e.kind === "u");
        if (i >= 0 && i < list.length) mine.around = list.slice(Math.max(0, i - 2), i + 3).map((e) => rowOf(state, w, e, e.kind === "u" ? pos : null, reg));
      }
    } else if (isPlayer(state)) {
      const m = d.me.modes[mode];
      mine = { pos: null, placement: R.placement(m ? m.placed : 0, placements(state)) };
    }
    // the co-op friends: always there, those below the list's end under it (friends); "friends" shows only them and you
    const pals = safe("friend rows", () => friendRows(state, w, list, mode, region, reg), []);
    let friends = [];
    if (filter === "friends") {
      const self = list.some((e) => e.kind === "u") ? [rowOf(state, w, { ...userE, mode }, mine.pos, reg)] : [];
      out = [...pals, ...self].sort((a, b) => b.mmr - a.mmr);
      if (mine) mine = { ...mine, inList: true, around: undefined };
    } else if (filter !== "unknown" && filter !== "fa") {
      const end = rows.length > limit && out.length ? out[out.length - 1].mmr : -1;
      const inside = pals.filter((x) => x.kind === "f" && x.mmr >= end);
      // at the same MMR the career's own players come first
      if (inside.length) out = [...out, ...inside].sort((a, b) => b.mmr - a.mmr || (a.kind === "f") - (b.kind === "f"));
      friends = pals.filter((x) => !out.some((o) => o.key === x.key));
    }
    const realOf = d.real && Array.isArray(d.real[mode]) ? d.real[mode] : [];
    const real = { count: realOf.length, on: setting("realPlayers", state) !== false, at: (d.real && d.real.at) || null };
    return { mode, region, filter, rows: out, me: mine, friends, hasFriends: pals.length > 0, total: list.length, showRandoms, freeAgents, real, career: isPlayer(state) ? "player" : "manager", season: state.season };
  }

  /** a profile: a pro ("p<id>"), an unknown player ("r<id>") or the user ("u") */
  function profile(state, q) {
    const d = data(state);
    const w = world(state, d);
    const key = String((q && q.key) || "");
    const kind = key[0];
    const reg = regionMap(state, w);
    const out = { key, kind, modes: {}, hall: [], h2h: d.me.h2h[key] || null, duo: d.me.duo[key] || null, career: isPlayer(state) ? "player" : "manager" };
    if (kind === "u") {
      const u = userOf(state);
      if (!u) return X.ERR("player");
      Object.assign(out, { name: clanName(state,u), org: (teamOf(state, u.teamId) || {}).name || null, region: regionOf(state, u), rating: Number(u.rating) || null, followers: u.followers || 0, age: u.age });
      for (const mode of R.MODES) {
        const s = modeSummary(state, d, w, mode);
        out.modes[mode] = s.mmr == null ? null : { mmr: s.mmr, tier: s.tier, div: s.div, peak: s.peak, peakRank: s.peakRank, games: s.w + s.l, trend: 0, pos: s.pos, placement: s.placement };
      }
      out.seasons = d.me.seasons.slice(0, 8);
      return out;
    }
    if (kind === "f") {
      // a co-op friend with a career of their own: what their hub told us
      const f = CO().linked().find((x) => x.id === key.slice(1));
      if (!f) return X.ERR("player");
      Object.assign(out, { name: f.name, org: f.org || null, region: f.region || null, online: f.online });
      for (const mode of R.MODES) {
        const m = f.modes[mode];
        const r = m ? R.rankOf(m.mmr, mode) : null;
        out.modes[mode] = m ? { mmr: m.mmr, tier: r.i, div: r.div, peak: m.peak, peakRank: peakRank(m.peak, mode), games: m.games, trend: 0, pos: R.position(m.mmr, W.ladder(w, mode).map((e) => e.mmr), mode, { dense: W.denseOf(w), top: w.top }) } : null;
      }
      return out;
    }
    if (kind === "p") {
      const p = playerOf(state, Number(key.slice(1)));
      if (!p) return X.ERR("player");
      const t = teamOf(state, p.teamId);
      const u = userOf(state);
      Object.assign(out, {
        id: p.id,
        name: p.name,
        org: t ? t.name : null,
        orgTag: t ? t.abbrev || null : null,
        fa: p.teamId === -1,
        region: regionOf(state, p),
        rating: Number(p.rating) || null,
        age: p.age,
        followers: p.followers || 0,
        nation: p.nation || null,
        rel: u ? { him: Math.round(score(p.id, u.id)), me: Math.round(score(u.id, p.id)) } : null,
        fromRanked: p.rankedFrom != null,
        crew: crewOf(p.id),
      });
      // parties: the record together, the chemistry, and what the user can do from here
      if (u) {
        const cand = partyCands(state, d, w, partyIds(d).length ? 3 : 2).find((x) => x.id === p.id) || null;
        const rec = canRecommend(state, d, u, p);
        Object.assign(out, {
          pal: d.me.pals[p.id] || null,
          chem: chemOf(u.id, p.id),
          follows: followerIds(state).has(p.id),
          club: u.teamId != null && u.teamId >= 0 && p.teamId === u.teamId,
          inParty: partyIds(d).includes(p.id),
          invite: setting("parties", state) !== false && cand && partyIds(d).length < W.PARTY.maxMates && !d.pending ? cand.status : null,
          recommend: rec.ok ? "ok" : p.teamId === -1 && d.me.pals[p.id] ? rec.why : null,
          scrim: scrimsOn(state) && scrimFriend(state, u, p, 2) && (chemOf(u.id, p.id) >= 30 || score(p.id, u.id) >= 30) ? (scrimsOf(d).next ? "busy" : "ok") : null,
        });
      }
    } else if (kind === "r") {
      const row = W.findRandom(w, Number(key.slice(1)));
      if (!row) {
        const signed = (w.signed || []).find((x) => x[0] === Number(key.slice(1)));
        return signed ? { ...X.ERR("signed"), key: "p" + signed[1] } : X.ERR("player");
      }
      const r = W.randomOf(row);
      const age = W.ageOf(r.born, state.currentDate);
      const now = W.randomSkill(r.ceiling, age, r.prime);
      const later = W.randomSkill(r.ceiling, age + 1, r.prime);
      Object.assign(out, {
        id: r.id,
        name: r.tag,
        org: null,
        fa: true,
        region: r.region,
        age: Math.floor(age),
        cons: Math.round(r.cons * 100),
        act: Math.round(r.act * 100),
        phase: later > now + 15 ? "rising" : later < now - 15 ? "falling" : "peak",
        trial: d.trials.find((x) => x.rid === r.id) || null,
      });
    } else return X.ERR("player");
    for (const mode of R.MODES) {
      const s = W.statsOf(w, key, mode);
      if (!s) {
        out.modes[mode] = null;
        continue;
      }
      const sorted = W.ladder(w, mode).map((e) => e.mmr);
      const inIt = W.isIn(w, key); // no place for one who is out of ranked (no free agents)
      const r = R.rankOf(s.mmr, mode);
      out.modes[mode] = { mmr: s.mmr, tier: r.i, div: r.div, peak: s.peak, peakRank: peakRank(s.peak, mode), games: s.games, trend: s.mmr - s.prev, pos: !inIt ? null : R.position(s.mmr, sorted.filter((x, i) => i !== sorted.indexOf(s.mmr)), mode, { dense: W.denseOf(w), top: w.top }) };
    }
    for (const [season, modes] of Object.entries(w.hall || {}).sort((a, b) => Number(b[0]) - Number(a[0]))) {
      const row = { s: Number(season), m: {} };
      for (const mode of R.MODES) {
        const list = modes[mode] || [];
        const i = list.findIndex((x) => x[0] === key);
        if (i >= 0) row.m[mode] = [i + 1, list[i][1]];
      }
      out.hall.push(row);
    }
    out.region = out.region || reg({ kind, id: out.id });
    return out;
  }

  /** manager: invite an unknown player to a trial (he answers in 3 days) */
  function trial(state, q) {
    if (isPlayer(state)) return X.ERR("manager");
    const d = data(state);
    const w = world(state, d);
    const rid = Number(String((q && q.key) || "").slice(1));
    const row = W.findRandom(w, rid);
    if (!row) return X.ERR("player");
    const team = teamOf(state, state.userTeamId);
    if (!team) return X.ERR("club");
    if (team.playerIds.length >= rosterMax()) return X.ERR("full");
    if (d.trials.some((x) => x.rid === rid)) return X.ERR("open");
    if (d.trials.length >= 3) return X.ERR("trials");
    d.trials.push({ rid, tag: row[1], since: state.currentDate, until: W.addDays(state.currentDate, 3) });
    return { ok: true, until: W.addDays(state.currentDate, 3) };
  }

  /** the trials end: the player says yes or no by the club's strength, a yes signs him */
  function trialsDay(state, d, w) {
    if (isPlayer(state) || !d.trials.length) return;
    const team = teamOf(state, state.userTeamId);
    const keep = [];
    for (const t of d.trials) {
      if (t.until > state.currentDate) {
        keep.push(t);
        continue;
      }
      const row = W.findRandom(w, t.rid);
      if (!row || !team) continue;
      const rand = ctx.career.rand(`ranked:trial:${t.rid}:${t.until}`);
      const r = W.randomOf(row);
      const skill = W.randomSkill(r.ceiling, W.ageOf(r.born, state.currentDate), r.prime);
      const rating = R.ratingOfSkill(skill, 2);
      const best = team.playerIds.map((id) => playerOf(state, id)).filter(Boolean).reduce((a, p) => Math.max(a, Number(p.rating) || 0), 0);
      const chance = R.clamp(0.75 - Math.max(0, rating - best) * 0.06, 0.1, 0.9);
      if (team.playerIds.length >= rosterMax() || rand() >= chance) {
        ctx.career.mail({ title: tx(X.T.trialNoTitle, { name: r.tag }), body: tx(X.T.trialNoBody, { name: r.tag, club: team.name }) }, state);
        continue;
      }
      const p = makeRealPlayer(state, w, row, rand);
      if (!p || !sign(state, p, team, rand, "trial")) continue;
      ctx.career.mail({ title: tx(X.T.trialYesTitle, { name: p.name }), body: tx(X.T.trialYesBody, { name: p.name, club: team.name, rating: p.rating }) }, state);
      ctx.career.news({ headline: tx(X.T.signedRandomTitle, { name: p.name, club: team.name, pos: "?", mode: "2v2" }), body: tx(X.T.trialNews, { name: p.name, club: team.name }), category: "transfer", teamId: team.id, playerId: p.id }, state);
      ctx.career.remember({ type: "ranked:signed", text: `${team.name} signed ${p.name} after a trial`, players: [p.id], teams: [team.id], data: { from: "trial" } });
      note(state, d, "signed", { pid: p.id, name: p.name, club: team.name, mine: true });
    }
    d.trials = keep;
  }
  ctx.events.on("game:day-advanced", ({ state }) =>
    safe("trials", () => {
      if (!on(state) || isPlayer(state)) return;
      const d = data(state);
      const w = world(state, d);
      trialsDay(state, d, w);
      commit(d, w);
    })
  );

  function compact(state) {
    const d = data(state);
    if (!worlds.get(d) && !d.world) return { ready: false };
    const w = world(state, d);
    const u = userOf(state);
    const out = { ready: true, player: !!u, modes: {}, games: 0, limit: grindLimit(state), started: !!d.me.start, invites: d.me.invites.length };
    if (!u) {
      const top = W.ladder(w, 2)[0];
      out.top = top ? { name: nameOf(state, w, top), mmr: top.mmr } : null;
      return out;
    }
    out.games = d.me.today && d.me.today.date === state.currentDate ? d.me.today.games : 0;
    const pv = partyView(state, d);
    out.party = pv ? { name: pv.name, w: pv.w, l: pv.l } : null;
    for (const mode of R.MODES) {
      const m = d.me.modes[mode];
      if (!m || m.mmr == null) continue;
      const pl = R.placement(m.placed, placements(state));
      const r = R.rankOf(m.mmr, mode);
      out.modes[mode] = { tier: pl.done ? r.i : null, div: pl.done ? r.div : null, mmr: pl.done ? m.mmr : null, placed: pl.played, of: pl.of, pos: pl.done ? userPosition(state, d, w, mode, null) : null, streak: m.streak || 0, bonus: W.nextStreakBonus(d.me, mode, placements(state), streakLevel(state)) };
    }
    return out;
  }

  const current = () => {
    const state = ctx.game.state();
    if (!on(state)) throw new Error("ranked:off");
    return state;
  };
  const saved = (r) => {
    if (r && r.ok && !ctx.game.matchRunning()) {
      try {
        ctx.game.save();
      } catch (e) {
        ctx.log.warn("could not save: " + e.message);
      }
    }
    return r;
  };
  const READ = { duringMatch: true };

  ctx.actions.register("view", () => view(current()), READ);
  ctx.actions.register("leaderboard", (q) => leaderboard(current(), q), READ);
  ctx.actions.register("profile", (q) => profile(current(), q), READ);
  ctx.actions.register("start", (q) => {
    const state = current();
    if (!isPlayer(state)) return X.ERR("career");
    const d = data(state);
    const start = {};
    for (const mode of R.MODES) {
      const tier = q && q.tier != null && q.tier !== "skill" ? Number(q.tier) : null;
      start[mode] = tier == null || !Number.isFinite(tier) ? suggestedStart(state, mode) : R.mmrOfTier(tier, mode);
      const m = W.userMode(d.me, mode);
      if (!m.placed) {
        m.mmr = start[mode];
        m.u = 1;
      }
    }
    d.me.start = start;
    const u = userOf(state);
    ctx.career.remember({ type: "ranked:start", text: `${u ? u.name : "?"} started ranked`, players: u ? [u.id] : [], data: { start } });
    return saved({ ok: true, start });
  });
  ctx.actions.register("queue", (q) => {
    const r = queue(current(), q);
    // queued in the hub: the game's offer of the next match is done with
    if (r && r.ok !== false) nextOff("queued in the hub");
    return r;
  });

  // ------------------------------------------------------------------ the next match from inside Rocket League
  // After a ranked match in Rocket League our BakkesMod plugin shows the result and "hold Square (X) or F to search
  // again" (next_match.h). The hold comes back as bm:next-match: the same mode is queued here, the window opens its
  // search screen (search, match found and countdown run as always, behind the game) and the stages go to the
  // game's notice, until the next match loads. While the offer shows, the hub stays behind the game (keep-rl-open
  // asks nextHolds()). Co-op matches keep the hub's way (the party is managed there).
  // the offer keeps the hub behind the game this long; then the hub may come. The menu inside the game shows the
  // result itself: it waits for the winners' cars and a moment to hold the key
  const holdMs = () => (gameMenuOn() ? 8000 : 120000);
  let next = { offerAt: 0, mode: 0, live: false }; // live: a queue started from the game
  const nextOn = (state) => setting("nextInGame", state) !== false;
  const nextSend = (stage, extra) => safe("next-match", () => bmSend({ cmd: "next-match", stage, ...(extra || {}) }), false);
  function nextOff(why) {
    if (!next.offerAt && !next.live) return;
    next = { offerAt: 0, mode: 0, live: false };
    nextSend("off");
    ctx.log.info(`next match in game: off (${why})`);
  }
  // the menu inside Rocket League is back: its own button searches the next one
  ctx.events.on("ingame:scene", () => nextOff("the menu is back"));
  const modeTitle = (mode) => `RANKED ${String(R.MODE_KEYS[mode] || "").toUpperCase()}`;
  /** the offer after a ranked match in Rocket League: the result, the rank, and the hold to search again */
  function nextOffer(state, r) {
    if (!r || r.how !== "rl" || !R.MODES.includes(r.mode)) return;
    const report = safe("ranked postmatch", () => menuReport(state, r), null);
    if (!nextOn(state)) {
      if (report) nextSend("off", {report});
      return;
    }
    const de = lang() === "de";
    const sc = Array.isArray(r.score) ? `${r.score[0]}:${r.score[1]}${r.ot ? (de ? " n.V." : " OT") : ""}` : "";
    const verdict = r.won ? (de ? "SIEG" : "WIN") : de ? "NIEDERLAGE" : "LOSS";
    const head = `${verdict} ${sc}${r.placement && !r.placement.done ? "" : ` · ${r.delta >= 0 ? "+" : ""}${Math.round(r.delta)} MMR`}`;
    const sub =
      r.placement && !r.placement.done
        ? de
          ? `Platzierung ${r.placement.played} / ${r.placement.of}`
          : `Placement ${r.placement.played} / ${r.placement.of}`
        : `${R.rankName(R.rankOf(r.mmr, r.mode), lang(), true)} · ${Math.round(r.mmr)} MMR`;
    next = { offerAt: Date.now(), mode: r.mode, live: false };
    if (nextSend("offer", { title: modeTitle(r.mode), head, sub, mode: r.mode, report })) ctx.log.info(`next match in game: offered (${R.MODE_KEYS[r.mode]})`);
  }
  /** the user held the key in the game: the same mode again, as the window's own button queues it */
  function nextQueue(ev) {
    const state = current();
    const mode = next.mode || Number(ev && ev.mode);
    // a co-op friend's end screen offered the next search of their own in the host's queue: the coop plugin takes it
    const s = CO().svc();
    if (!next.offerAt && s && typeof s.queueOffer === "function" && safe("queue offer", () => s.queueOffer(), false)) return;
    if (!next.offerAt || !R.MODES.includes(mode) || !isPlayer(state)) {
      ctx.log.info("next match in game: a hold without an offer: ignored");
      return nextSend("off");
    }
    const r = queue(state, { mode, how: "rl" });
    if (!r || r.ok === false) {
      const de = lang() === "de";
      ctx.log.info(`next match in game: the queue refused (${(r && r.error) || "?"}): the offer shows again`);
      next.offerAt = Date.now();
      return nextSend("offer", { title: modeTitle(mode), head: de ? "Suche nicht möglich" : "Could not search", sub: de ? "Mehr dazu im Hub" : "More in the hub", mode });
    }
    const p = data(state).pending;
    // together: the search shows on every hub (the owner: "the hub opens with the search and the opponents, then the
    // game again"); the game comes back at the kickoff. Solo: the hub stays behind the game, the search shows there.
    const together = CO().coopMates(state, data(state)).length > 0;
    // live in both: the game's notice follows the search (found) and goes off when the match starts
    next = { offerAt: Date.now(), mode, live: true };
    nextSend("search", { title: modeTitle(mode), sub: lang() === "de" ? "Gegner werden gesucht" : "Looking for opponents", mode, waitMs: Number(p && p.wait) || 6000 });
    if (together) {
      const w = ctx.services.has("rl-window") ? safe("rl-window", () => ctx.services.get("rl-window"), null) : null;
      if (w && typeof w.toHub === "function") safe("rl-window", () => w.toHub("co-op: the next match is searched"));
    }
    ctx.ui.push("nextQueued", { mode });
    ctx.log.info(`next match in game: ${R.MODE_KEYS[mode]} queued from Rocket League`);
    saveQuietly();
  }
  ctx.events.on("bm:next-match", (ev) => safe("next match", () => (ev && ev.action === "queue" ? nextQueue(ev) : null)));
  /** the friend's guest screen: the host's party and its match as they are now (no career of ours needed) */
  ctx.actions.register("coopGuest", () => ({ ok: true, fp: friendParty() }), READ);
  /** the friend opens Rocket League for the host's party (the Play page's button) */
  ctx.actions.register("coopGame", () => {
    const s = CO().svc();
    return { ok: !!(s && typeof s.prepareGame === "function" && s.prepareGame()) };
  });
  /** the friend searches ranked on their own in the host's career (its shared queue), or stops */
  ctx.actions.register("coopQueue", (q) => {
    const s = CO().svc();
    const m = Number(q && q.mode);
    return { ok: !!(s && typeof s.queueEnter === "function" && s.queueEnter(m >= 1 && m <= 3 ? m : 2)) };
  });
  ctx.actions.register("coopUnqueue", () => {
    const s = CO().svc();
    return { ok: !!(s && typeof s.queueLeave === "function" && s.queueLeave()) };
  });
  // our search in the host's queue changed: the screen follows (its window hears its own plugin only)
  ctx.events.on("coop:q", (ev) => safe("coop q", () => ctx.ui.push("party", { kind: "queue", phase: (ev && ev.phase) || "", why: (ev && ev.why) || "", name: (ev && ev.name) || "" })));
  /** the friend leaves the co-op party they are in (the Play page's button) */
  ctx.actions.register("coopLeave", () => {
    const s = CO().svc();
    return { ok: !!(s && typeof s.leaveParty === "function" && s.leaveParty()) };
  });
  /**
   * Leave the queue: only while searching, like in the real game. Once a match is found it is played (in Rocket
   * League or simulated): a plain cancel is refused ("locked").
   * keep: the window's own way out of a launch that failed or a game that ended without a result. It stops the
   * game but keeps the match: while the game still holds it, { live: true } — the window then stops it the game's
   * own way (window.hub.cancelPlay) and calls this again; our fixture goes, the match can be started again or
   * simulated as a last resort. Never an MMR change.
   */
  ctx.actions.register(
    "cancel",
    (q) => {
      const state = current();
      const d = data(state);
      const p = d.pending;
      // keep: stop the game but keep the queued match (after a launch that failed)
      const keep = !!(q && q.keep);
      if (!keep && next.live && !(p && (p.found || p.started))) nextOff("search left");
      if (!p) return { ok: true };
      // a co-op match being started or played: its start stops (nothing counts); it stays found, to start again
      if (p.coop && p.started) {
        if (!keep) return X.ERR("locked");
        const svc = CO().svc();
        if (svc) safe("coop cancel", () => svc.cancelMatch(p.id));
        p.started = false;
        p.failed = true;
        p.coop.why = "cancelled";
        return saved({ ok: true, kept: true });
      }
      if (!keep && (p.found || p.started)) return X.ERR("locked");
      const soft = !!(q && q.soft);
      if (p.started && p.fixtureId != null && state.pendingMatch === p.fixtureId) {
        const pause = soft && keep && mainFn("pauseUnfinishedMatch");
        if (pause) {
          // Manual exit from Rocket League: abort cleanly without closing/crashing RL so "Start again" works immediately
          if (ffWait && ffWait.fid === p.fixtureId) {
            clearTimeout(ffWait.timer);
            ffWait = null;
          }
          const said = safe("match status", () => ctx.game.get("main", "matchStatus"), null) || {};
          // played to the end after all, and the game has not read the result yet: it counts. The game's own cancel
          // looks there first too ("paused": a match that was left stays without a result)
          const read = mainFn("tryApplyResultFile");
          const own = rankedFixtures(state).find((f) => f.id === p.fixtureId);
          if (read && own) safe("last result", () => read({ paused: true }));
          if (own && own.played) {
            ctx.log.info(`ranked: the result of fixture ${own.id} was there when the match was to be stopped: it counts`);
            return saved({ ok: true, counted: true });
          }
          pause();
          if (state.pendingMatch != null) return { ok: true, live: true };
          if (countReport(state, d, rankedFixtures(state).find((f) => f.id === p.fixtureId))) return saved({ ok: true, counted: true });
          clearForfeit(d, "manual exit");
          purge(state, d);
          ctx.log.info(`ranked match aborted after manual exit: Rocket League stays open for relaunch (the game's status: ${said.phase || "-"}/${said.step || "-"})`);
          return saved({ ok: true, kept: !!d.pending, live: false });
        }
        if (!keep) p.abort = true;
        return { ok: true, live: true };
      }
      if (p.started) {
        // the window stopped a match that already ended by a forfeit (the game had no result): it counts
        if (keep && countReport(state, d, rankedFixtures(state).find((f) => !f.played && f.id === p.fixtureId))) return saved({ ok: true, counted: true });
        if (keep && ffWait && ffWait.fid === p.fixtureId) {
          clearTimeout(ffWait.timer);
          ffWait = null;
        }
        if (!keep) p.abort = true;
        purge(state, d);
      }
      if (keep) return saved({ ok: true, kept: !!d.pending });
      if (d.pending === p) {
        if (p.started || p.fixtureId != null) ctx.log.info("ranked match cancelled before the result: no MMR change");
        d.pending = null;
        if (CO().coopMates(state, d).length) CO().phase("idle");
        // friends of the shared queue in it: they search on (or, once it had started, their search is over)
        if (p.started) poolDone(p, "cancelled");
        else backToPool(p, "the user left the search");
      }
      return saved({ ok: true });
    },
    { duringMatch: true }
  );
  ctx.actions.register(
    "resultSeen",
    () => {
      const state = ctx.game.state();
      if (!on(state)) return { ok: false };
      const d = data(state);
      if (!d.last) return { ok: true };
      d.last = null;
      // on disk too: otherwise the result shows again after the next start
      saveQuietly();
      return { ok: true };
    },
    READ
  );
  /** the search is over: the match is found and locked (no leaving any more; the window calls this) */
  ctx.actions.register("found", () => {
    const state = current();
    const d = data(state);
    if (!d.pending) return X.ERR("none");
    // a co-op friend who went while the queue searched: no match (the "cancelled" push says why)
    if (checkCoop(state, d)) {
      saveQuietly();
      return X.ERR("coopGone");
    }
    d.pending.found = true;
    if (CO().coopMates(state, d).length) CO().phase("found", d.pending.mode, guestView(state, d));
    for (const pid of d.pending.pool || []) qTell(pid, "found", d.pending.mode, "", true);
    if (next.live) {
      const p = d.pending;
      const de = lang() === "de";
      const names = (p.opps || []).map((e) => e.name).filter(Boolean).join(" & ");
      nextSend("found", { title: modeTitle(p.mode), head: de ? "Match gefunden" : "Match found", sub: names ? `vs ${names} · ${Math.round(R.avg(p.opps.map((x) => x.mmr)))} MMR` : "", mode: p.mode });
    }
    return saved({ ok: true, match: pendingView(state, d) });
  });
  /**
   * Play the found match. how "rl": in Rocket League. how "sim": the quick sim, within the daily cap; a match
   * queued for the sim had its cap checked at the queue. rescue: the last resort after Rocket League failed (or
   * cannot start any more): simulated past the daily cap, it counts like any game.
   */
  ctx.actions.register("play", (q) => {
    const state = current();
    const d = data(state);
    const p = d.pending;
    if (!p) return X.ERR("none");
    if (p.started) return X.ERR("busy");
    if (ctx.game.matchRunning()) return X.ERR("match");
    nextOff("the match starts");
    if (q && q.how === "rl") return playReal(state, d);
    const queuedForSim = p.how === "sim";
    const rescue = !!(q && q.rescue) && p.how !== "sim" && (p.failed || !rlStatus(state, p.mode).ok);
    if (!queuedForSim && !rescue && simsToday(state, d) >= simCap(state)) return X.ERR("simCap");
    p.found = true;
    if (rescue) ctx.log.info(`ranked ${R.MODE_KEYS[p.mode]}: Rocket League failed, the found match is simulated as a last resort (counts)`);
    const res = simulate(state, d);
    return saved(resolve(state, d, { ...res, how: "sim" }));
  });
  ctx.actions.register("trial", (q) => saved(trial(current(), q)));
  ctx.actions.register(
    "party",
    (q) => {
      const state = current();
      if (!isPlayer(state)) return X.ERR("career");
      const d = data(state);
      const mode = Number(q && q.mode) === 3 ? 3 : 2;
      return { ok: true, mode, list: [...CO().candidates(state, d, mode), ...partyCands(state, d, world(state, d), mode)], party: partyView(state, d), asks: { left: Math.max(0, asksPerDay(state) - askedToday(state, d).n), of: asksPerDay(state) } };
    },
    READ
  );
  ctx.actions.register("partyInvite", (q) => saved(invite(current(), q)));
  /**
   * Leave a co-op match before it is on (found, or after a start that failed): nothing counts for anybody. Never
   * for a match that is on. Solo matches stay locked once found, like in Rocket League.
   */
  ctx.actions.register("coopDrop", () => {
    const state = current();
    const d = data(state);
    const p = d.pending;
    // already gone (called off a moment ago): nothing left to give up
    if (!p) return saved({ ok: true, gone: true });
    if (!isCoopMatch(state, p) || p.started) return X.ERR("locked");
    ctx.log.info(`ranked co-op: ${p.id} left before it was on: no MMR change`);
    d.pending = null;
    CO().phase("idle");
    // friends of the shared queue in it: their search is over too (nothing counts)
    poolDone(p, "called off");
    return saved({ ok: true });
  });
  ctx.actions.register("partyLeave", (q) => saved(leaveParty(current(), q)));
  ctx.actions.register("recommend", (q) => saved(recommend(current(), q)));
  ctx.actions.register("scrimAnswer", (q) => saved(scrimAnswer(current(), q)));
  ctx.actions.register("scrimAsk", (q) => saved(scrimAsk(current(), q)));
  ctx.actions.register("scrimPlay", (q) => {
    const r = scrimPlay(current(), q);
    return r && r.started ? r : saved(r);
  });
  ctx.actions.register("realList", (q) => saved(realList(current(), q)));
  /**
   * The settings page's button: the season ends now (the page asked first). Everything a season end does:
   * history, rewards, the soft reset (as the setting seasonReset says) and new placements for everyone.
   */
  ctx.actions.register("seasonNow", () => {
    const state = ctx.game.state();
    if (!on(state)) return { ok: false, toast: both({ de: "Erst eine Karriere laden (mit Ranked an).", en: "Load a career first (with ranked on)." }) };
    if (ctx.game.matchRunning()) return { ok: false, toast: both({ de: "Nicht während eines Spiels.", en: "Not during a match." }) };
    const d = data(state);
    if (d.pending && d.pending.started) return { ok: false, toast: both({ de: "Erst das laufende Ranked-Spiel beenden.", en: "Finish the ranked match that is running first." }) };
    const w = world(state, d);
    d.pending = null;
    const old = seasonOf(state, d, w).n;
    seasonChange(state, d, w);
    commit(d, w);
    saved({ ok: true });
    const n = seasonOf(state, d, w).n;
    return { ok: true, season: n, toast: both({ de: "Saison {old} beendet: Saison {n} beginnt mit neuen Platzierungsspielen.", en: "Season {old} ended: season {n} starts with new placement matches." }, { old, n }) };
  });
  /**
   * Is Rocket League still running? The match screen's way out after a crash: a match in Rocket League can be
   * stopped by hand only once the game is gone (so a lost match is never simply started over).
   */
  /**
   * Where Rocket League is, from our BakkesMod plugin's status (cheap, read often while a ranked match is on):
   * { plugin: the plugin answers, where: "menu" | "offline-match" | ..., match: how far the game is with our match:
   * "live" (every car is there, it counts), "loaded" (it stands, the cars come), "" (not yet: Rocket League may
   * still be in the last match's arena, and a loading screen looks like the menu to the plugin) }.
   * The window notices with it that a match is over without a result (back in the menu, Rocket League gone).
   */
  ctx.actions.register(
    "liveWhere",
    () => {
      const state = ctx.game.state();
      const d = isCareer(state) ? data(state) : null;
      const p = d && d.pending;
      const bm = safe("bm status", () => ctx.services.get("bm-plugin"), null);
      const st = bm && typeof bm.status === "function" ? safe("bm status", () => bm.status(), null) : null;
      const ours = !!(p && p.started && p.fixtureId != null && state.pendingMatch === p.fixtureId);
      const said = (ours && safe("match status", () => ctx.game.get("main", "matchStatus"), null)) || {};
      const match = !ours ? "" : state.liveGame === true || said.phase === "inmatch" ? "live" : said.phase === "starting" && said.step === "kickoff" ? "loaded" : "";
      return { ok: true, plugin: !!(st && st.alive), where: st && st.alive ? String(st.where || "unknown") : null, match, started: !!(p && p.started), coop: !!(p && p.coop) };
    },
    READ
  );
  ctx.actions.register(
    "alive",
    () => {
      if (process.env.RLC_RANKED_RL_RUNNING === "1" || process.env.RLC_RANKED_RL_RUNNING === "0") return { ok: true, running: process.env.RLC_RANKED_RL_RUNNING === "1" };
      if (process.platform !== "win32") return { ok: true, running: false };
      try {
        const out = require("child_process").execFileSync("tasklist", ["/FI", "IMAGENAME eq RocketLeague.exe", "/NH", "/FO", "CSV"], { windowsHide: true, timeout: 5000, encoding: "utf8" });
        return { ok: true, running: /"RocketLeague\.exe"/i.test(String(out)) };
      } catch (e) {
        return { ok: true, running: true };
      }
    },
    READ
  );
  ctx.actions.register(
    "notes",
    () => {
      const state = ctx.game.state();
      if (!on(state)) return [];
      return data(state).notes.filter((n) => !n.seen);
    },
    READ
  );
  ctx.actions.register("seen", (q) => {
    const state = ctx.game.state();
    if (!on(state)) return { ok: false };
    const ids = new Set(((q && q.ids) || []).map(Number));
    for (const n of data(state).notes) if (ids.has(n.id)) n.seen = true;
    return { ok: true };
  });

  const quickLayout = () => Array.from({ length: 16 }, (_, i) => Number(ctx.settings.get("qcSlot" + i) ?? i));
  let swapping = false;
  ctx.events.on("settings:changed:ranked", ({ key, value, before }) => {
    if (swapping || !key.startsWith("qcSlot")) return;
    const other = quickLayout().findIndex((id, i) => id === Number(value) && key !== "qcSlot" + i);
    if (other < 0) return;
    swapping = true;
    try {
      ctx.settings.set("qcSlot" + other, before);
    } finally {
      swapping = false;
    }
  });
  ctx.actions.register("qcReset", () => {
    for (let i = 0; i < 16; i++) ctx.settings.set("qcSlot" + i, String(i));
    for (let i = 0; i < 4; i++) ctx.settings.set("qcTeam" + i, i ? "ALL" : "TEAM");
    return { ok: true };
  });

  ctx.services.provide("ranked", {
    /** does what the player plays in a friend's world count in this save as well? (setting; the Road to Pro asks too) */
    friendGames: (stateArg) => setting("friendGames", stateArg || ctx.game.state()) !== false,
    /** Real pro & semi-pro peers at matching 2v2 MMR for Road to Pro Evaluated Rating anchoring */
    peers: (stateArg) =>
      safe(
        "service peers",
        () => {
          const state = stateArg || ctx.game.state();
          if (!on(state)) return [];
          const d = data(state);
          const w = world(state, d);
          return (state.players || [])
            .filter((p) => p && p.id !== state.userPlayerId && p.teamId >= 0 && !p.retired && Number(p.rating) >= 58)
            .map((p) => {
              const s2 = W.statsOf(w, "p" + p.id, 2);
              return s2 && Number.isFinite(s2.mmr) ? { id: p.id, rating: Number(p.rating), mmr: Math.round(s2.mmr) } : null;
            })
            .filter(Boolean);
        },
        []
      ),
    /** Full living ranked ladder pool (ALL global pros + subs + ALL Diamond I+ randoms) for Road to Pro Discord & 6Mans */
    advanceRoad: daily,
    bindStack(state,p,m) {
      const d=data(state), w=world(state,d);
      if(w.pros[p.id]) return;
      const existing=w.rnd.find(row=>String(row[1]).toLowerCase()===p.name.toLowerCase());
      if(existing) W.promoteRandom(w,existing[0],p.id);
      else w.pros[p.id]=[1,2,3].flatMap(mode=>{
        const mmr=m["mmr"+mode]||m.mmr||1450;
        return [mmr,100,mode===2?Math.max(m.peakMmr||0,mmr):mmr,mmr,0];
      });
      commit(d,w);
    },
    /** Road to Pro together: a co-op friend starts on the user's level ({ 1, 2, 3 }: MMR), as somebody new to the ladder */
    levelFriend: (state, pid, mmrs) => safe("service levelFriend", () => {
      const p = playerOf(state, pid);
      if (!on(state) || !isCoop(p)) return false;
      const d = data(state), w = world(state, d);
      if (!w.pros[p.id]) W.syncPros(w, state.players.filter((x) => isPro(state, x)).map((x) => ({ id: x.id, rating: Number(x.rating) || 60, name: x.name })));
      if (!w.pros[p.id]) return false;
      for (const m of R.MODES) if (Number(mmrs?.[m]) > 0) W.setMode(w.pros[p.id], 0, m, { mmr: mmrs[m], u: 0.35, peak: mmrs[m], prev: mmrs[m], games: 0 });
      commit(d, w);
      return true;
    }, false),
    /** one game with your party, simulated: the same queue, limits and rating changes as the button on the Ranked page */
    simParty: (stateArg, mode) => safe("service simParty", () => {
      const state = stateArg || ctx.game.state();
      if (!on(state) || !isPlayer(state)) return X.ERR("career");
      const d = data(state);
      const q = queue(state, { mode: Number(mode) === 3 ? 3 : 2, how: "sim" });
      if (!q || q.ok === false || !d.pending) return q || X.ERR("none");
      d.pending.found = true;
      return saved(resolve(state, d, { ...simulate(state, d), how: "sim" }));
    }, X.ERR("none")),
    /** a player's rating in a mode, or null */
    ratingOf: (state, pid, mode) => safe("service ratingOf", () => {
      const x = W.statsOf(world(state, data(state)), "p" + pid, Number(mode) || 2);
      return x && Number.isFinite(x.mmr) ? Math.round(x.mmr) : null;
    }, null),
    roadSessions: (s,id) => {
      const d=data(s);
      return d.sessionDate===s.currentDate?Object.values(d.sessions?.[id]||{}).map(x=>({...x})):[];
    },
    /** Live top #5 anchor of a mode plus worldTop scale so Road to Pro bots match Ranked bot difficulty 1:1 */
    topAnchor: (stateArg, mode) =>
      safe(
        "service topAnchor",
        () => {
          const state = stateArg || ctx.game.state();
          if (!on(state)) return null;
          const d = data(state);
          const w = world(state, d);
          const m = R.MODES.includes(Number(mode)) ? Number(mode) : 2;
          return { ...topAnchor(state, w, m), top: w.top };
        },
        null
      ),
    /** Synchronized [worldPos, regionPos] lookup for the user and any external MMR against Ranked's live ladders */
    leaderboardPositions: (stateArg) =>
      safe(
        "service leaderboardPositions",
        () => {
          const state = stateArg || ctx.game.state();
          if (!on(state)) return null;
          const d = data(state);
          const w = world(state, d);
          const showRandoms = setting("showRandoms", state) !== false;
          const sig = [
            state.currentDate || "",
            w.day || "",
            w.top || "",
            showRandoms ? 1 : 0,
            w.only ? w.only.size : "all",
            w.rnd?.length || 0,
            d.me?.modes?.[1]?.mmr ?? "",
            d.me?.modes?.[2]?.mmr ?? "",
            d.me?.modes?.[3]?.mmr ?? "",
          ].join("|");
          if (w._lbSnap && w._lbSnap.sig === sig) return w._lbSnap.val;
          const regFn = regionMap(state, w);
          const dense = W.denseOf(w);
          const user = {};
          const sortedWorld = {};
          const sortedReg = {};
          const rankMaps = { 1: new Map(), 2: new Map(), 3: new Map() };
          for (const mode of R.MODES) {
            const sslMin = mode === 1 ? 1350 : 1860;
            const userE = isPlayer(state) ? userLadderEntry(state, d, mode) : null;
            let list = W.ladder(w, mode, { extra: userE ? [userE] : [] }).map((e) => ({ ...e, mode }));
            if (!showRandoms) list = list.filter((e) => e.kind !== "r" || W.isReal(w, e.id));
            const seenReg = {};
            const sw = [];
            const sr = {};
            for (let i = 0; i < list.length; i++) {
              const e = list[i];
              const er = regFn(e);
              const rPos = (seenReg[er] = (seenReg[er] || 0) + 1);
              sw.push(e.mmr);
              (sr[er] ||= []).push(e.mmr);
              if (e.kind === "u") {
                const wPos = i + 1 <= dense ? i + 1 : userPosition(state, d, w, mode, null);
                const regExact = rPos <= Math.max(30, Math.round(dense * (W.REGION_SHARE[er] || 0.1))) ? rPos : userPosition(state, d, w, mode, er);
                user[mode] = [wPos || i + 1, regExact || rPos];
              }
              // Only SSL entries display #World · #Region under their rank badge
              if (e.mmr >= sslMin) {
                rankMaps[mode].set(e.key, [i + 1, rPos, er, e.mmr]);
              }
            }
            // Refine any SSL entries that sit past `dense` using the exact population curve
            for (const [key, info] of rankMaps[mode]) {
              const [iPos, rPos, er, mmr] = info;
              const share = W.REGION_SHARE[er] || 0.1;
              const rDense = Math.max(30, Math.round(dense * share));
              const wRank = iPos <= dense ? iPos : R.position(mmr, sw, mode, { dense, top: w.top, share: 1 });
              const rRank = rPos <= rDense ? rPos : R.position(mmr, sr[er] || [], mode, { dense: rDense, top: w.top, share });
              rankMaps[mode].set(key, [wRank, rRank]);
            }
            sortedWorld[mode] = sw;
            sortedReg[mode] = sr;
          }
          const val = {
            user,
            rankMaps,
            top: w.top,
            dense,
            posFor(mode, mmr, region) {
              const m = Number(mode);
              const valNum = Number(mmr);
              if (!R.MODES.includes(m) || !Number.isFinite(valNum) || valNum <= 0) return null;
              const reg = String(region || "eu").toLowerCase();
              const sw = sortedWorld[m] || [];
              const sr = sortedReg[m]?.[reg] || [];
              const share = W.REGION_SHARE[reg] || 0.1;
              const wPos = R.position(valNum, sw, m, { dense, top: w.top, share: 1 });
              const rPos = R.position(valNum, sr, m, { dense: Math.max(30, Math.round(dense * share)), top: w.top, share });
              return [wPos, rPos];
            },
          };
          Object.defineProperty(w, "_lbSnap", { value: { sig, val }, configurable: true, writable: true, enumerable: false });
          return val;
        },
        null
      ),
    discordPool: (stateArg, regionArg) =>
      safe(
        "service discordPool",
        () => {
          const state = stateArg || ctx.game.state();
          if (!on(state)) return [];
          const d = data(state);
          const w = world(state, d);
          const homeReg = String(regionArg || "eu").toLowerCase();
          const snap = ctx.services.get("ranked")?.leaderboardPositions?.(state);
          const rankMaps = snap?.rankMaps || { 1: new Map(), 2: new Map(), 3: new Map() };
          const out = [];
          const teamById = new Map((state.teams || []).map((t) => [t.id, t]));
          for (const p of state.players || []) {
            if (!p || p.id === state.userPlayerId || p.retired) continue;
            const tm = teamById.get(p.teamId);
            if (tm?.national || tm?.duelSide) continue;
            const signed = Boolean(tm && !tm.rlcFreeAgent);
            const pReg = regionOf(state, p);
            const s1 = W.statsOf(w, "p" + p.id, 1);
            const s2 = W.statsOf(w, "p" + p.id, 2);
            const s3 = W.statsOf(w, "p" + p.id, 3);
            const mmr2 = s2 && Number.isFinite(s2.mmr) ? Math.round(s2.mmr) : Math.round(1100 + Math.max(0, (p.rating || 60) - 45) * 30);
            const mmr3 = s3 && Number.isFinite(s3.mmr) ? Math.round(s3.mmr) : Math.round(mmr2 - 60);
            const mmr1 = s1 && Number.isFinite(s1.mmr) ? Math.round(s1.mmr) : Math.round(Math.max(850, mmr2 * 0.64));
            const mmr = Math.max(mmr2, mmr3);
            const p1 = s1 && Number.isFinite(s1.peak) ? Math.round(s1.peak) : mmr1 + 25;
            const p2 = s2 && Number.isFinite(s2.peak) ? Math.round(s2.peak) : mmr2 + 30;
            const p3 = s3 && Number.isFinite(s3.peak) ? Math.round(s3.peak) : mmr3 + 25;
            const peakMmr = Math.max(mmr, p2, p3);
            const peakMode = p3 > p2 ? "3v3" : "2v2";
            const pk = "p" + p.id;
            out.push({
              id: "p:" + p.id,
              playerId: p.id,
              ...(p.rlcDiscordFriend ? { community: true } : {}),
              name: p.name,
              region: pReg,
              isHomeRegion: pReg === homeReg,
              mmr,
              peakMmr,
              peakMode,
              peak1: p1,
              peak2: p2,
              peak3: p3,
              mmr1,
              mmr2,
              mmr3,
              rk1: rankMaps[1].get(pk) || null,
              rk2: rankMaps[2].get(pk) || null,
              rk3: rankMaps[3].get(pk) || null,
              // a pro has a club: somebody strong without one can be asked, and says yes or no for himself
              pro: signed && (p.rating || 0) >= 72,
              semi: (p.rating || 0) >= 60 && !(signed && p.rating >= 72),
              club: tm?.rlcFreeAgent?null:tm?.name||null,
              clubId: tm?.id??null,
              clubTag: tm?.abbrev || null,
            });
          }
          for (const row of w.rnd || []) {
            if (!row) continue;
            const rowReg = typeof row[2] === "number" ? W.REGIONS[row[2]] || "eu" : String(row[2] || "eu").toLowerCase();
            const raw1 = Number(row[10]);
            const raw2 = Number(row[15]);
            const raw3 = Number(row[20]);
            const best = Math.max(Number.isFinite(raw2) ? raw2 : -1, Number.isFinite(raw3) ? raw3 : -1, Number.isFinite(raw1) ? raw1 : -1);
            if (best < 835) continue; // Diamond I+ only
            const mmr2 = Number.isFinite(raw2) && raw2 > 0 ? Math.round(raw2) : 0;
            const mmr3 = Number.isFinite(raw3) && raw3 > 0 ? Math.round(raw3) : 0;
            const mmr1 = Number.isFinite(raw1) && raw1 > 0 ? Math.round(raw1) : 0;
            const peak1 = Number(row[12]);
            const peak2 = Number(row[17]);
            const peak3 = Number(row[22]);
            const peakMmr = Math.round(Math.max(best, Number.isFinite(peak2) ? peak2 : 0, Number.isFinite(peak3) ? peak3 : 0));
            const rk = "r" + row[0];
            out.push({
              id: "r:" + row[0],
              playerId: null,
              name: String(row[1]),
              region: rowReg,
              isHomeRegion: rowReg === homeReg,
              mmr: Math.round(best),
              peakMmr,
              peakMode: (Number.isFinite(peak3) ? peak3 : 0) > (Number.isFinite(peak2) ? peak2 : 0) ? "3v3" : "2v2",
              peak1: Number.isFinite(peak1) && peak1 > 0 ? Math.round(peak1) : mmr1 ? mmr1 + 25 : 0,
              peak2: Number.isFinite(peak2) && peak2 > 0 ? Math.round(peak2) : mmr2 ? mmr2 + 30 : 0,
              peak3: Number.isFinite(peak3) && peak3 > 0 ? Math.round(peak3) : mmr3 ? mmr3 + 25 : 0,
              mmr1,
              mmr2,
              mmr3,
              rk1: rankMaps[1].get(rk) || null,
              rk2: rankMaps[2].get(rk) || null,
              rk3: rankMaps[3].get(rk) || null,
              pro: false,
              semi: best >= 1860,
              club: null,
              clubId: null,
              clubTag: null,
            });
          }
          return out;
        },
        []
      ),
    quickChat: token => ({
      token, slots: quickLayout(),
      teams: [0, 1, 2, 3].map(i => (ctx.settings.get("qcTeam" + i) ?? (i ? "ALL" : "TEAM")) === "TEAM"),
    }),
    clanBoard(state,id) {
      const fx = state.fixtures?.find(f=>f.id===Number(id));
      if (!fx?.rlcRanked || fx.rlcRanked.scrim != null || !clanService()) return null;
      const p = data(state).pending;
      return p && p.fixtureId===fx.id ? clanMatch(state,p) : null;
    },
    boardPeople: (state, fx) =>
      safe("scoreboard people", () => {
        const p = data(state).pending;
        return p && p.fixtureId === fx.id ? boardPeople(state, p) : [];
      }, []),
    /** the game shows the next-match offer (or a search started from it): the hub stays behind the game */
    nextHolds: () => !!(next.live || (next.offerAt && Date.now() - next.offerAt < holdMs())),
    /** may a ranked match offer the next one from inside Rocket League (the setting) */
    menuReport: (state, fx) => safe("ranked game menu", () => {
      const p = data(state).pending;
      if (!p || p.id !== fx.rlcRanked.id) return null;
      return menuReport(state, {...p, mmr:p.userMmr, placed:fx.rlcRanked.rank?.i >= 0});
    }, null),
    nextOn: () => safe("service nextOn", () => nextOn(ctx.game.state()), false),
    /** Ensure a Road-to-Pro Discord friend exists in state.players + ranked world + relations so they appear in Ranked Party invites! */
    syncDiscordFriend(state, friend) {
      return safe(
        "syncDiscordFriend",
        () => {
          const s = state || ctx.game.state();
          if (!s || !on(s) || !isPlayer(s) || !friend || !friend.name) return null;
          const u = userOf(s);
          if (!u) return null;
          const d = data(s);
          const w = world(s, d);
          const cleanName = String(friend.name).trim();
          let p =
            (friend.playerId != null ? playerOf(s, Number(friend.playerId)) : null) ||
            (s.players || []).find((x) => x && !x.retired && !x.isUser && String(x.name || "").toLowerCase() === cleanName.toLowerCase()) ||
            null;
          const mmr2 = Math.max(600, Math.min(2500, Math.round(Number(friend.mmr2 || friend.mmr) || 1450)));
          const mmr3 = Math.max(600, Math.min(2500, Math.round(Number(friend.mmr3 || mmr2 - 35) || 1415)));
          const mmr1 = Math.max(500, Math.min(2200, Math.round(Number(friend.mmr1 || Math.round(mmr2 * 0.78)) || 1120)));
          const peak2 = Math.max(mmr2, Math.round(Number(friend.peakMmr) || mmr2 + 55));
          const estRating = Math.round(R.clamp(R.ratingOfSkill(mmr2, 2), 48, 92));
          if (!p) {
            const nextPid = (s.players || []).reduce((mx, x) => Math.max(mx, Number(x && x.id) || 0), 0) + 1;
            const make = league("makePlayer");
            const rand = typeof ctx.career.rand === "function" ? ctx.career.rand(`discord-friend:${cleanName}:${nextPid}`) : Math.random;
            const used = new Set((s.players || []).map((x) => x && x.name));
            const reg = String(friend.region || regionOf(s, u) || "eu").toLowerCase();
            p = make
              ? safe("makePlayer", () => make(rand, used, { id: nextPid, teamId: -1, age: Number(friend.age) || 17, rating: estRating, name: cleanName }), null)
              : null;
            if (!p || typeof p !== "object") {
              p = {
                id: nextPid,
                name: cleanName,
                age: Number(friend.age) || 17,
                rating: estRating,
                ratingExact: estRating,
                potential: Math.min(95, estRating + 8),
                teamId: -1,
                retired: false,
                followers: 120,
                titles: [],
                season: { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 },
              };
            }
            p.home = reg;
            p.rlcDiscordFriend = true;
            s.players.push(p);
          }
          const random=w.rnd.find(x=>String(x[1]).toLowerCase()===cleanName.toLowerCase());
          if(random && !w.pros[p.id]) {W.promoteRandom(w,random[0],p.id);commit(d,w);}
          if (!w.pros[p.id]) {
            w.pros[p.id] = [
              mmr1, 100, Math.max(mmr1, mmr1 + 40), mmr1, 10,
              mmr2, 100, peak2, mmr2, 24,
              mmr3, 100, Math.max(mmr3, mmr3 + 45), mmr3, 18,
            ];
            commit(d, w);
          }
          // whoever plays only one mode has no rating in the others yet, and could not be queued with
          for (const [m, mmr, peak] of [[2, mmr2, peak2], [3, mmr3, mmr3]])
            if (!Number.isFinite(W.statsOf(w, "p" + p.id, m)?.mmr)) {
              W.setMode(w.pros[p.id], 0, m, { mmr, u: 100, peak, prev: mmr, games: 0 });
              commit(d, w);
            }
          const curTo = score(p.id, u.id);
          const curFrom = score(u.id, p.id);
          if (curTo < 45) ctx.career.relate(p.id, u.id, 45 - curTo, "discord: friend");
          if (curFrom < 40) ctx.career.relate(u.id, p.id, 40 - curFrom, "discord: friend");
          return { ok: true, pid: p.id, name: p.name, mmr2 };
        },
        null
      );
    },
    /** Put 1 (2v2) or 1-2 (3v3) Discord friends straight into the user's active Ranked Party! */
    joinDiscordParty(state, friends, mode = 2) {
      return safe(
        "joinDiscordParty",
        () => {
          const s = state || ctx.game.state();
          if (!s || !on(s) || !isPlayer(s)) return { ok: false, why: "career" };
          const d = data(s);
          const w = world(s, d);
          if (d.pending) return { ok: false, why: "queued" };
          if (d.me.party && d.me.party.since !== s.currentDate) endParty(s, d, "day");
          const wantMode = Number(mode) === 3 ? 3 : 2;
          const maxMates = wantMode === 3 ? 2 : 1;
          const list = (Array.isArray(friends) ? friends : [friends]).filter(Boolean).slice(0, maxMates);
          if (!list.length) return { ok: false, why: "empty" };
          if (d.me.party) endParty(s, d, "user");
          const joined = [];
          for (const fr of list) {
            const reg = this.syncDiscordFriend(s, fr);
            if (!reg || reg.pid == null) continue;
            startParty(s, d, reg.pid, "discord");
            joined.push(reg.name);
          }
          if (d.me.party) d.me.party.mode = wantMode;
          commit(d, w);
          saveQuietly();
          return { ok: joined.length > 0, joined, mode: wantMode, party: partyView(s, d) };
        },
        { ok: false, why: "error" }
      );
    },
    /** Remove a Discord friend from Ranked Party & drop relation so they leave the invite list */
    removeDiscordFriend(state, name) {
      return safe(
        "removeDiscordFriend",
        () => {
          const s = state || ctx.game.state();
          if (!s || !on(s) || !isPlayer(s) || !name) return { ok: false };
          const u = userOf(s);
          const d = data(s);
          const p = (s.players || []).find((x) => x && !x.isUser && String(x.name || "").toLowerCase() === String(name).toLowerCase());
          if (!p || !u) return { ok: false };
          if (mateOf(d, p.id)) dropMate(s, d, p.id, "user");
          d.me.invites = (d.me.invites || []).filter((x) => x && x.pid !== p.id);
          const cur = score(p.id, u.id);
          if (cur > -10) ctx.career.relate(p.id, u.id, -15 - cur, "discord: removed friend");
          saveQuietly();
          return { ok: true, pid: p.id };
        },
        { ok: false }
      );
    },
    /** the user's ranked standing per mode (road-to-pro's scouts read it): [{ mode, mmr, tier, div, placement, pos, regionPos, w, l, form }] */
    standing: () =>
      safe(
        "service standing",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return null;
          const d = data(state);
          const w = world(state, d);
          return [1, 2, 3].map((mode) => modeSummary(state, d, w, mode));
        },
        null
      ),
    /** the setting "First kickoff waits for you" (the rivals' showmatches hold their first kickoff by it too) */
    holdKickoff: () => safe("service holdKickoff", () => setting("holdKickoff", ctx.game.state()) !== false, true),
    /** a player's ranked numbers over every game (the user's; pros keep none here): the titles' trackers */
    statsOf: (pid) =>
      safe(
        "service statsOf",
        () => {
          const state = ctx.game.state();
          if (!on(state) || Number(pid) !== state.userPlayerId) return null;
          return { ...totalsOf(data(state).me) };
        },
        null
      ),
    /**
     * The editor (Settings → Editor): the user's MMR in a mode set by hand, e.g. a start rank picked by mistake. The
     * placements count as played (the rank shows at once), the peaks follow; the match history stays. Returns the new
     * { mmr, tier, div } or null.
     */
    /** `of`: a career that is only being made is not the open one yet (Road to Pro's start) */
    setUserMmr: (mode, mmr, of) =>
      safe(
        "service setUserMmr",
        () => {
          const state = of || ctx.game.state();
          if (!on(state) || !isPlayer(state)) return null;
          const m = Number(mode);
          if (!R.MODES.includes(m) || !Number.isFinite(Number(mmr))) return null;
          const d = data(state);
          const v = Math.round(R.clamp(Number(mmr), R.RULES.minMmr, R.RULES.maxMmr));
          if (!d.me.start) d.me.start = {};
          for (const x of R.MODES) if (d.me.start[x] == null) d.me.start[x] = x === m ? v : suggestedStart(state, x);
          const mm = W.userMode(d.me, m);
          mm.mmr = v;
          mm.placed = Math.max(Number(mm.placed) || 0, placements(state));
          mm.peak = Math.max(mm.peak == null ? v : mm.peak, v);
          mm.seasonPeak = v;
          ctx.log.info(`editor: ${R.MODE_KEYS[m]} MMR set to ${v}`);
          safe("push", () => ctx.ui.push("party", { kind: "editor" }));
          const r = R.rankOf(v, m);
          return { mmr: v, tier: r.i, div: r.div };
        },
        null
      ),
    /**
     * The editor: another player's MMR in every mode, { [mode]: { mmr, tier, div } }, or null (ranked is off, not a
     * player career, or he is not in the ranked world: the user, a retired player).
     */
    playerMmrs: (pid) =>
      safe(
        "service playerMmrs",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return null;
          const row = world(state, data(state)).pros[pid];
          if (!row) return null;
          const out = {};
          for (const m of R.MODES) {
            const x = W.modeOf(row, 0, m);
            const r = x ? R.rankOf(x.mmr, m) : null;
            out[m] = { mmr: x ? x.mmr : null, tier: r ? r.i : -1, div: r ? r.div : 0 };
          }
          return out;
        },
        null
      ),
    /**
     * The editor: another player's MMR in one mode, set by hand. He plays at that strength from now on (W.setProMmr),
     * so the ladder does not pull him back to what his rating says. Returns { mmr, tier, div } or null.
     */
    setPlayerMmr: (pid, mode, mmr) =>
      safe(
        "service setPlayerMmr",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return null;
          const p = state.players.find((x) => x && x.id === Number(pid));
          if (!isPro(state, p)) return null;
          const d = data(state);
          const w = world(state, d);
          if (!w.pros[p.id]) syncWorldPros(state, w);
          const x = W.setProMmr(w, { id: p.id, rating: Number(p.rating) || 60 }, mode, mmr);
          if (!x) return null;
          d.world = W.pack(w);
          ctx.log.info(`editor: ${p.name} ${R.MODE_KEYS[Number(mode)]} MMR set to ${x.mmr}`);
          safe("push", () => ctx.ui.push("party", { kind: "editor" }));
          const r = R.rankOf(x.mmr, Number(mode));
          return { mmr: x.mmr, tier: r.i, div: r.div };
        },
        null
      ),
    /** the editor: a ranked rule of this career (rewardWins or placements, 1 to 10); returns the value set or null */
    setRule: (key, value) =>
      safe(
        "service setRule",
        () => {
          const state = ctx.game.state();
          const LIMITS = { rewardWins: [1, 10], placements: [1, 10], partyAsks: [1, 30], quickSims: [0, 30] };
          if (!on(state) || !isPlayer(state) || !LIMITS[key]) return null;
          const [lo, hi] = LIMITS[key];
          const n = Number(value);
          const v = Math.round(R.clamp(Number.isFinite(n) ? n : hi, lo, hi));
          ctx.settings.set(key, v, state);
          safe("push", () => ctx.ui.push("party", { kind: "editor" }));
          return v;
        },
        null
      ),
    /** the user's MMR in every mode for the editor: { [mode]: { mmr, tier, div, placed } }, max */
    userMmrs: () =>
      safe(
        "service userMmrs",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return null;
          const d = data(state);
          const out = {};
          for (const m of R.MODES) {
            const mm = (d.me.modes || {})[m] || {};
            const mmr = mm.mmr != null ? mm.mmr : d.me.start && d.me.start[m] != null ? d.me.start[m] : null;
            const r = mmr != null ? R.rankOf(mmr, m) : null;
            out[m] = { mmr, tier: r ? r.i : -1, div: r ? r.div : 0, placed: R.placement(mm.placed, placements(state)).done };
          }
          return { modes: out, max: R.RULES.maxMmr, rules: { rewardWins: rewardWins(state), placements: placements(state), partyAsks: asksPerDay(state), quickSims: simCap(state) } };
        },
        null
      ),
    /** the user's rank and position in a mode: { mmr, tier, div, pos, placed, streak, bonus (the next win's streak bonus) } or null */
    me: (mode) =>
      safe(
        "service me",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return null;
          const d = data(state);
          const s = modeSummary(state, d, world(state, d), R.MODES.includes(Number(mode)) ? Number(mode) : 2);
          return s.mmr == null ? null : { mmr: s.mmr, tier: s.tier, div: s.div, pos: s.pos, placed: s.placement.done, streak: s.streak || 0, bonus: s.bonus || 0 };
        },
        null
      ),
    /** a pro's MMR and position in a mode, or null */
    of: (pid, mode) =>
      safe(
        "service of",
        () => {
          const state = ctx.game.state();
          if (!on(state)) return null;
          const d = data(state);
          const w = world(state, d);
          const m = R.MODES.includes(Number(mode)) ? Number(mode) : 2;
          const s = W.statsOf(w, "p" + Number(pid), m);
          if (!s) return null;
          const r = R.rankOf(s.mmr, m);
          return {
            mmr: s.mmr,
            tier: r.i,
            div: r.div,
            rank: { de: R.rankName(r, "de"), en: R.rankName(r, "en") },
            pos: !W.isIn(w, "p" + Number(pid)) ? null : R.position(s.mmr, W.ladder(w, m).map((e) => e.mmr).filter((x) => x !== s.mmr), m, { dense: W.denseOf(w), top: w.top }),
          };
        },
        null
      ),
    /** the user's party of today: { id, name, g, w, l, chem, chem0, club } or null */
    party: () =>
      safe(
        "service party",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return null;
          return partyView(state, data(state));
        },
        null
      ),
    /** the user's party partners: [{ id, g, w, l, sessions, last }], most games first */
    pals: () =>
      safe(
        "service pals",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return [];
          const pals = data(state).me.pals || {};
          return Object.entries(pals)
            .map(([id, x]) => ({ id: Number(id), g: x.g, w: x.w, l: x.l, sessions: x.sessions || 0, last: x.last }))
            .sort((a, b) => b.g - a.g);
        },
        []
      ),
    /**
     * Friends & messages (plugin "social"): what is open for the user and the answers to it. Each one that changes
     * the save returns { ok, ... } like the actions do; the caller saves.
     */
    /** the pros who asked the user to queue, still open: [{ pid, name, mode, why, until, at }] */
    invites: () =>
      safe(
        "service invites",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state) || setting("parties", state) === false) return [];
          const d = data(state);
          return (d.me.invites || [])
            .filter((x) => x && x.until >= state.currentDate && !partyIds(d).includes(Number(x.pid)))
            .map((x) => ({ pid: Number(x.pid), name: (playerOf(state, Number(x.pid)) || {}).name || "?", mode: x.mode === 3 ? 3 : 2, why: x.why || "friend", until: x.until, at: x.at || null }));
        },
        []
      ),
    /** queue with someone (he asked: a yes; else he answers by relation, form and rank): the party action's answer */
    invite: (pid, mode) => safe("service invite", () => invite(ctx.game.state(), { pid, mode }), X.ERR("error")),
    /** say no to a pro's invite: it goes, he takes it a little personally */
    declineInvite: (pid) =>
      safe(
        "service declineInvite",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state)) return X.ERR("career");
          const d = data(state);
          const had = (d.me.invites || []).some((x) => Number(x.pid) === Number(pid));
          if (!had) return X.ERR("gone");
          d.me.invites = d.me.invites.filter((x) => Number(x.pid) !== Number(pid));
          const u = userOf(state);
          if (u && fxOn(state)) ctx.career.relate(Number(pid), u.id, -0.3, "ranked: said no to queueing");
          return { ok: true };
        },
        X.ERR("error")
      ),
    /** can the user ask him to queue now? { 2: status, 3: status } with "ok" | "inParty" | "asked" | "tired" | "mode" | "far3", or null */
    partyStatus: (pid) =>
      safe(
        "service partyStatus",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !isPlayer(state) || setting("parties", state) === false) return null;
          const d = data(state);
          if (!d.me.start || d.pending) return null;
          if (partyIds(d).length >= W.PARTY.maxMates && !partyIds(d).includes(Number(pid))) return null;
          const w = world(state, d);
          const out = {};
          for (const mode of [2, 3]) {
            if (partyIds(d).length && mode === 2) continue; // the third of a party is for 3v3
            const c = partyCands(state, d, w, mode).find((x) => x.id === Number(pid));
            out[mode] = c ? (c.far3 ? "far3" : c.status) : null;
          }
          return out;
        },
        null
      ),
    /** scrims: the offers waiting for an answer and the one agreed: { offers: [view], next: view|null } */
    scrims: () =>
      safe(
        "service scrims",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !scrimsOn(state)) return { offers: [], next: null };
          const sc = scrimsOf(data(state));
          return { offers: sc.offers.filter((o) => !o.until || o.until >= state.currentDate).map((o) => scrimView(state, o)), next: scrimView(state, sc.next) };
        },
        { offers: [], next: null }
      ),
    /** can the user ask this pro for a scrim? (another org, the user has one, nothing agreed yet) */
    canScrim: (pid) =>
      safe(
        "service canScrim",
        () => {
          const state = ctx.game.state();
          if (!on(state) || !scrimsOn(state)) return false;
          const sc = scrimsOf(data(state));
          return !sc.next && scrimFriend(state, userOf(state), playerOf(state, Number(pid)), 3);
        },
        false
      ),
    answerScrim: (id, yes) => safe("service answerScrim", () => scrimAnswer(ctx.game.state(), { id, yes }), X.ERR("error")),
    askScrim: (pid, mode, bestOf) => safe("service askScrim", () => scrimAsk(ctx.game.state(), { pid, mode, bestOf }), X.ERR("error")),
    /** the top of a ladder: [{ key, name, mmr }] */
    top: (mode, n) =>
      safe(
        "service top",
        () => {
          const state = ctx.game.state();
          if (!on(state)) return [];
          const d = data(state);
          const w = world(state, d);
          const m = R.MODES.includes(Number(mode)) ? Number(mode) : 2;
          return W.ladder(w, m, { extra: isPlayer(state) ? [userLadderEntry(state, d, m)] : [] })
            .slice(0, R.clamp(Number(n) || 10, 1, 100))
            .map((e) => ({ key: e.key, name: nameOf(state, w, e), mmr: e.mmr }));
        },
        []
      ),
  });

  ctx.log.info("Ranked ready");

  return {
    deactivate() {
      if (purgeTimer) clearTimeout(purgeTimer);
      safe("profiles", () => profiles.restore(), null);
      uninstallLive();
    },
    _internal: { data, world, daily, queue, resolve, view, leaderboard, profile, purge, playReal, finishLive, rlStatus, trial, trialsDay, orgsDay, compact, installLive, uninstallLive, isLive: () => !!liveOff, partyCands, invite, endParty, recommend, scrimsDay, scrimPlay, scrimAsk, scrimAnswer, askUser, lineupFor },
  };
};

/**
 * A pro's final place on a ladder that leaves the user out: `i` its index there (0 = the best pro), `userAt` the
 * user's own final place (1 = #1) or null. A pro at or below the user's place is one further down.
 */
module.exports.placeWithUser = function placeWithUser(i, userAt) {
  const place = Number(i) + 1;
  return Number(userAt) >= 1 && place >= Number(userAt) ? place + 1 : place;
};
