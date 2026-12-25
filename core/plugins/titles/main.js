"use strict";

/**
 * Titles (main process): the titles players show above their car in Rocket League.
 *
 *  - pick    your club's players and your own player show the title you chose (Garage → Title)
 *  - duels   winners of the game's own 1v1/2v2 events get 1v1/2v2 World / Regional Champion titles
 *  - multi   "2-Time World Champion" for players with several 3v3 world titles
 *
 * Game parts used (engine/titles.js unless noted):
 *   TIER, KINDS                      the title kinds (the duel kinds are added while "duels" is on)
 *   best, choices                    hooked: the multiple title goes on top
 *   chosen, describe, give, seasonYear, keyOf
 *   engine:matchTitleLines           hooked: the picked titles replace the game's choice in the match lines
 *   engine:bestTitle                 hooked: banners ask the exported best(), which does not see the hook above
 *   league:finishDuel                hooked: a 1v1/2v2 event is over, its winners get their title
 *   league:playerById                players of a match
 *
 *  - all     every Rocket League title can be picked (rl-titles.json, from OpenRLApi, MIT)
 *  - custom  your own titles: your text in one of Rocket League's title colours
 */
const logic = require("./logic");
const R = require("./rewards");
const S = require("./seasons");

const EARN_PREFIX = "earn:";

let catalogCache = null;
let lobbyCache = null;
/** the catalog's titles a ranked lobby draws from (rewards.js lobbyPools), once */
const lobbyPools = () => lobbyCache || (lobbyCache = R.lobbyPools(catalog()));
/** every Rocket League title (loaded once, the first time it is needed) */
function catalog() {
  if (!catalogCache) {
    try {
      catalogCache = logic.indexCatalog(require("./rl-titles.json"));
    } catch (e) {
      catalogCache = logic.indexCatalog(null);
    }
  }
  return catalogCache;
}

module.exports = function activate(ctx) {
  const store = ctx.store.define({
    version: 2,
    defaults: () => ({ picks: {}, imported: false, custom: [], earned: {}, seasons: {} }),
    // v2: ranked season titles as a short text per player (seasons.js), they were megabytes of the save
    migrations: { 2: (data) => S.compactAll(data) },
  });
  const on = (key) => ctx.settings.get(key) !== false;

  const T = (name) => ctx.game.get("titles", name);
  const missing = ["TIER", "KINDS", "best", "choices", "chosen", "describe", "give", "seasonYear", "keyOf"].filter((n) => T(n) === undefined);
  if (missing.length) {
    ctx.log.warn(`the game's titles (engine/titles.js) are missing ${missing.join(", ")}: the plugin does nothing`);
    return {};
  }
  // always the current functions of the titles file (other plugins may hook them too)
  const game = {
    best: (p) => T("best")(p),
    choices: (p) => T("choices")(p),
    chosen: (p, key) => T("chosen")(p, key),
    describe: (t) => T("describe")(t),
    give: (p, t) => T("give")(p, t),
    seasonYear: (state) => T("seasonYear")(state),
    keyOf: (name) => T("keyOf")(name),
  };
  const playerById = (state, id) => {
    const fn = ctx.game.get("league", "playerById");
    if (typeof fn === "function") return fn(state, id);
    return (state.players || []).find((p) => p && p.id === id) || null;
  };

  // ---------------------------------------------------------------- 1v1 / 2v2 titles

  let removeKinds = null;
  function syncKinds() {
    if (on("duels") && !removeKinds) removeKinds = logic.installDuelKinds(T("TIER"), T("KINDS"));
    else if (!on("duels") && removeKinds) {
      removeKinds();
      removeKinds = null;
    }
  }
  syncKinds();

  function catchUp(state) {
    if (!state || !on("duels") || !ctx.game.runsFor(state)) return;
    try {
      const n = logic.giveDuelTitles(state, game);
      if (n) ctx.log.info(`${n} title(s) for 1v1/2v2 wins given`);
    } catch (e) {
      ctx.log.warn("1v1/2v2 titles: " + e.message);
    }
  }

  if (ctx.hooks.has("league:finishDuel")) {
    ctx.hooks.after("league:finishDuel", (_result, args) => catchUp(args[0]));
  } else {
    ctx.log.warn("league:finishDuel not found: 1v1/2v2 titles are only given when a career is loaded");
  }

  // ---------------------------------------------------------------- "2-Time World Champion"

  ctx.hooks.around("titles:best", (next, p, ...rest) => (on("multi") ? logic.bestWithMulti(p, (x) => next(x, ...rest), game.describe) : next(p, ...rest)));
  ctx.hooks.around("titles:choices", (next, p, ...rest) => (on("multi") ? logic.choicesWithMulti(p, (x) => next(x, ...rest), game.describe) : next(p, ...rest)));
  if (ctx.hooks.has("engine:bestTitle")) {
    // the engine's bestTitle calls the titles file's exported best(), not the hooked one
    ctx.hooks.around("engine:bestTitle", (next, p, ...rest) => (on("multi") ? game.best(p) : next(p, ...rest)));
  }

  // ---------------------------------------------------------------- picks

  /** your own titles of a career: [{ n, text, color }] */
  function customOf(state) {
    if (!state || !store.has(state)) return [];
    const data = store.get(state);
    if (!Array.isArray(data.custom)) data.custom = [];
    return data.custom;
  }
  // ---------------------------------------------------------------- titles earned with us

  /**
   * the stored earned titles of a career: written out { [playerId]: [{ code, text, look, rank, src, at }] } (events,
   * effects), and the ranked seasons { [playerId]: "1-3:7 1/2#10" } (seasons.js)
   */
  function earnedStore(state) {
    if (!state || !ctx.game.runsFor(state)) return { earned: {}, seasons: {} };
    const data = store.get(state);
    for (const k of ["earned", "seasons"]) if (!data[k] || typeof data[k] !== "object") data[k] = {};
    return data;
  }
  /** every stored title and tracker colour of a player */
  function storedOf(state, pid) {
    const d = earnedStore(state);
    return S.expand(d.seasons[pid]).concat((d.earned[pid] || []).filter(Boolean));
  }
  /** a player's numbers for the trackers: the career's matches (player.career) and ranked matches (ranked keeps them) */
  function statsOf(p) {
    const c = (p && p.career) || {};
    let r = null;
    try {
      const rk = ctx.services.has("ranked") ? ctx.services.get("ranked") : null;
      if (rk && typeof rk.statsOf === "function") r = rk.statsOf(p.id);
    } catch (e) {
      r = null;
    }
    const sum = (k) => (Number(c[k]) || 0) + (Number(r && r[k]) || 0);
    return { games: sum("games"), goals: sum("goals"), assists: sum("assists"), saves: sum("saves"), shots: sum("shots"), mvps: sum("mvps"), wins: sum("wins"), rankedWins: Number(r && r.wins) || 0 };
  }
  const lang = () => {
    try {
      return ctx.game.language() === "de" ? "de" : "en";
    } catch (e) {
      return "en";
    }
  };
  /**
   * Where a title comes from, for the window: its { de, en } (the window picks), plus the game's language when it
   * is another one (ctx.t: the text with placeholders rewards.js keeps, looked up by the English, else English).
   */
  function srcFor(src) {
    if (!src || typeof src !== "object" || typeof ctx.t !== "function") return src || null;
    let code = "en";
    try {
      code = String(ctx.game.language() || "en");
    } catch (e) {
      /* English */
    }
    if (code === "de" || code === "en" || typeof src[code] === "string") return src;
    return { ...src, [code]: src.tpl && typeof src.tpl === "object" ? ctx.t(src.tpl, src.vars || undefined, code) : ctx.t(src, undefined, code) };
  }
  /** one earned title as the window and the match lines take it */
  function entryOf(t) {
    const id = R.LOOK[t.look] || R.LOOK.white;
    const x = catalog().byId.get(id);
    const col = x ? catalog().colors[x[2]] || {} : {};
    return { key: EARN_PREFIX + t.code, id, text: t.text, display: t.text, kind: "earned", color: col.c || "", glow: col.g || "", src: srcFor(t.src), rank: t.rank || 0, live: !!t.live, next: t.next || null, look: t.look, fx: t.fx || null };
  }
  /** a player's earned titles, best first: stored (seasons, events) and the trackers that are unlocked */
  function earnedOf(state, p) {
    if (!p || !on("earned")) return [];
    const stored = storedOf(state, p.id);
    // colour records (a ranked season's tracker colour) colour the trackers; they are no titles of their own
    const list = stored.filter((x) => !x.color);
    const colors = stored.filter((x) => x.color).map((x) => x.color);
    if (on("trackers")) list.push(...R.trackerTitles(statsOf(p), lang(), colors));
    return list.sort((a, b) => (b.rank || 0) - (a.rank || 0) || S.older(a, b)).map(entryOf);
  }
  /** the best stored title (a season, an event) for a player without a pick and without a game title; never a tracker */
  const bestEarned = (state, p) => earnedOf(state, p).find((e) => !e.live) || null;
  /** the notice for the user's own player: a title or a tracker colour earned */
  function tellUser(t) {
    const look = entryOf(t.color ? { code: t.code, text: "", look: t.color } : t);
    ctx.log.info(`title earned: ${t.text || "tracker colour " + t.color}`);
    ctx.ui.push("earned", { text: t.text || null, color: t.color || null, src: srcFor(t.src), look });
  }
  /** give a player a title (once per code); a notice for the user's own player, unless they have had it for long (quiet) */
  function award(state, pid, t, quiet = false) {
    if (!state || !t || !on("earned")) return false;
    if (storedOf(state, pid).some((x) => x.code === t.code)) return false;
    const all = earnedStore(state).earned;
    all[pid] = R.addTo(all[pid], t, state.currentDate || null);
    if (pid === state.userPlayerId && !quiet) tellUser(t);
    return true;
  }
  /**
   * a ranked season's end for a player: its titles and tracker colours (rewards.js seasonTitles), stored as the
   * season's result only (seasons.js). Returns how many of them are new.
   */
  function awardSeason(state, pid, season, level, positions) {
    if (!state || pid == null || !on("earned")) return 0;
    const stored = storedOf(state, pid);
    const had = new Set(stored.map((x) => x.code));
    const fresh = R.seasonTitles(season, level, positions).filter((t) => !had.has(t.code));
    if (!fresh.length) return 0;
    const d = earnedStore(state);
    // a season that already gave something (never in a normal career): what is new is written out beside it
    if (S.has(d.seasons[pid], season) || stored.some((x) => String(x.code).startsWith(`rs:${Number(season)}:`))) {
      for (const t of fresh) d.earned[pid] = R.addTo(d.earned[pid], t, state.currentDate || null);
    } else d.seasons[pid] = S.add(d.seasons[pid], season, level, positions);
    if (pid === state.userPlayerId) for (const t of fresh) tellUser(t);
    return fresh.length;
  }
  /** give every player of a club a title (an event's winners) */
  function awardTeam(state, teamId, t) {
    const team = (state && state.teams ? state.teams : []).find((x) => x && x.id === teamId);
    let n = 0;
    for (const id of (team && team.playerIds) || []) if (award(state, id, t)) n++;
    if (n) ctx.log.info(`${n} player(s) of ${team.name} earned "${t.text}"`);
    return n;
  }

  /** a pick beyond the game's own titles ("rl:<id>", "my:<n>", "earn:<code>"), as the settings allow */
  const extraFor = (state) => (key, p) => {
    if (typeof key === "string" && key.startsWith(EARN_PREFIX)) return p ? earnedOf(state, p).find((e) => e.key === key) || null : null;
    return logic.resolveExtra(key, { cat: catalog(), custom: customOf(state), all: on("all"), mine: on("custom") });
  };

  /** the picks of a career, with the picks of an older title mod taken over once */
  function picksOf(state) {
    const data = store.get(state);
    if (!data.picks || typeof data.picks !== "object") data.picks = {};
    if (!data.imported) {
      data.imported = true;
      const old = logic.oldPicks(state);
      for (const [id, key] of Object.entries(old)) if (data.picks[id] === undefined) data.picks[id] = key;
      if (Object.keys(old).length) ctx.log.info(`${Object.keys(old).length} title pick(s) of an older mod taken over`);
    }
    return data.picks;
  }

  // the match about to start (its fixture): the game writes the titles before it says which match is pending
  let starting = null;
  ctx.events.on("game:match-starting", (ev) => {
    const id = Array.isArray(ev && ev.args) ? Number(ev.args[0]) : NaN;
    starting = Number.isFinite(id) ? id : null;
  });

  function activeLobbyCarrier(view, state, ids) {
    const fixtures = (view && view.fixtures) || (state && state.fixtures) || [];
    const carrier = (f) => (f && ((f.rlcRanked && !f.rlcRanked.done && f.rlcRanked) || (f.rlcSixMans && !f.rlcSixMans.done && f.rlcSixMans) || (f.rlcRoadCup && !f.rlcRoadCup.done && f.rlcRoadCup))) || null;
    const pendingId = (state && state.pendingMatch != null ? state.pendingMatch : view && view.pendingMatch) ?? starting;
    if (pendingId != null) {
      const pfx = fixtures.find((f) => f && f.id === pendingId);
      const pc = carrier(pfx);
      if (pc && pc.tiers) return { fx: pfx, c: pc };
    }
    for (const f of fixtures) {
      const c = carrier(f);
      if (c && c.tiers && Array.isArray(ids) && ids.some((id) => c.tiers[id] != null)) return { fx: f, c };
    }
    // exportTitles() passes team.playerIds (club rosters), NOT fx.lineups ghost IDs!
    // Match the active unplayed Ranked / 6Mans / Road Cup fixture by its homeId/awayId or open status.
    for (let i = fixtures.length - 1; i >= 0; i--) {
      const f = fixtures[i];
      const c = carrier(f);
      if (f && !f.played && c && c.tiers && Object.keys(c.tiers).length) return { fx: f, c };
    }
    return null;
  }

  /** the match being started or played, or null */
  function matchNow(state) {
    const id = state && state.pendingMatch != null ? Number(state.pendingMatch) : starting;
    return id == null ? null : ((state && state.fixtures) || []).find((f) => f && f.id === id && !f.played) || null;
  }
  /**
   * Who stands on the pitch in this match, both sides: [player ids]. Not the squads of its two clubs: in drafted events
   * (Mixed Duos, the Captains Draft), ranked, cups and showmatches a club only carries people of other clubs.
   */
  function onPitch(state) {
    const fx = matchNow(state);
    if (!fx) return [];
    const league = (n) => ctx.game.get("league", n);
    const [teamById, lineupFor] = [league("teamById"), league("lineupFor")];
    const ids = [];
    for (const side of [fx.homeId, fx.awayId]) {
      let line = null;
      try {
        const team = typeof teamById === "function" ? teamById(state, side) : null;
        line = team && typeof lineupFor === "function" ? lineupFor(state, team, fx) : null;
      } catch (e) {
        line = null; // the fixture's own list then
      }
      if (!Array.isArray(line) || !line.length) line = (fx.lineups || {})[side];
      if (Array.isArray(line)) ids.push(...line);
    }
    return [...new Set(ids)];
  }
  /** the game's lines with one for everybody on the pitch it left out: their own title, as the game chooses it */
  function withPitch(lines, pitch, view) {
    const out = lines.slice();
    const has = (who) => out.some((l) => typeof l === "string" && l.split("\t")[0] === who);
    for (const id of pitch) {
      const p = playerById(view, id);
      const who = p && logic.lineKey(p, game.keyOf);
      if (!who || has(who)) continue;
      const t = game.chosen(p, null);
      if (t && t.id) out.push(`${who}\t${t.id}\t${t.text || ""}`);
    }
    return out;
  }
  /** the people on the pitch before the rest of the two squads: our plugin in Rocket League takes 16 titles at most */
  function pitchFirst(lines, pitch, lookup) {
    const keys = new Set();
    for (const id of pitch) {
      const p = lookup(id);
      if (!p) continue;
      keys.add(logic.lineKey(p, game.keyOf));
      keys.add(game.keyOf(logic.plainName(p.name)));
    }
    const first = (l) => typeof l === "string" && keys.has(l.split("\t")[0]);
    return [...lines.filter(first), ...lines.filter((l) => !first(l))];
  }

  if (ctx.hooks.has("engine:matchTitleLines")) {
    ctx.hooks.after("engine:matchTitleLines", (gameLines, gameArgs) => {
      let [lines, args, pitch] = [gameLines, gameArgs, []];
      // the game's own export asks for the squads of the two clubs; our own calls name who they want
      if (!ownCall && Array.isArray(lines) && Array.isArray(args[1])) {
        try {
          pitch = onPitch(ctx.game.state() || args[0]);
          lines = withPitch(lines, pitch, args[0] || ctx.game.state());
          args = [args[0], [...new Set([...args[1], ...pitch])], ...args.slice(2)];
        } catch (e) {
          ctx.log.warn("titles of the line-ups:", e);
          [lines, args, pitch] = [gameLines, gameArgs, []];
        }
      }
      const view0 = args[0] || ctx.game.state();
      const state0 = ctx.game.state() || view0;
      const hit = activeLobbyCarrier(view0, state0, args[1]);
      const extraIds = hit ? Object.keys(hit.c.tiers).map(Number) : [];
      const aliasIds = extraIds.length ? [...new Set([...(Array.isArray(args[1]) ? args[1] : []), ...extraIds])] : args[1];
      const lookupGhost = (id) => {
        const p = playerById(view0, id);
        if (p) return p;
        return hit && Array.isArray(hit.c.ghosts) ? hit.c.ghosts.find((g) => g && g.id === id) || null : null;
      };
      // last: the plain-letter names of the bots get their titles too (logic.plainAliases)
      const plain = (out) => logic.plainAliases(out, aliasIds, lookupGhost, game.keyOf);
      const dressed = plain(picks(lines, args));
      const out = pitch.length && Array.isArray(dressed) ? pitchFirst(dressed, pitch, lookupGhost) : dressed;
      // the game's own export (a match about to start): Rocket League's rows hold these (sendFx)
      try {
        linesWritten(out);
      } catch (e) {
        /* only the holding in Rocket League */
      }
      return out;
    });
  } else {
    ctx.log.warn("engine:matchTitleLines not found: picked titles do not reach Rocket League");
  }

  /** the picked titles in place of the game's choice (and the ranked lobby's) */
  function picks(lines, args) {
    if (!on("pick")) return lines;
    // the game passes a copy of the career ({ ...state, locker: null }): the picks live in the real one
    const state = ctx.game.state() || args[0];
    if (!state || !store.has(state)) return lines;
    const view = args[0] || state;
    const picked = logic.applyPicks(lines, args[1], {
      state: view,
      lookup: (id) => playerById(view, id),
      picks: picksOf(state),
      chosen: game.chosen,
      keyOf: game.keyOf,
      extra: extraFor(state),
      best: (p) => bestEarned(state, p),
    });
    return on("lobby") ? lobbyLines(picked, args[1], view, state) : picked;
  }

  /**
   * A ranked match: the players who wear nothing yet (the random players, pros without a title) get a title that
   * fits their rank (rewards.js lobbyTitle), so a high lobby is as colourful as in Rocket League. Ranked gives every
   * player's rank with the match (fixture.rlcRanked.tiers). The user and players with a title keep theirs.
   */
  function lobbyLines(lines, ids, view, state) {
    if (!Array.isArray(lines)) return lines;
    const hit = activeLobbyCarrier(view, state, ids);
    if (!hit) return lines;
    const c = hit.c;
    const tiers = c.tiers;
    const metas = c.meta || {};
    const ghosts = Array.isArray(c.ghosts) ? c.ghosts : [];
    const allIds = [...new Set([...(Array.isArray(ids) ? ids : []), ...Object.keys(tiers).map(Number)])];
    const out = lines.slice();
    const has = (who) => out.some((l) => typeof l === "string" && l.split("\t")[0] === who);
    let n = 0;
    for (const id of allIds) {
      if (tiers[id] == null) continue;
      const p = playerById(view, id) || ghosts.find((g) => g && g.id === id) || null;
      if (!p || p.isUser || id === (state && state.userPlayerId)) continue;
      const who = logic.lineKey(p, game.keyOf);
      if (!who || has(who)) continue;
      const t = R.lobbyTitle(p.name, tiers[id], lobbyPools(), lang(), metas[id] || null);
      if (!t || !t.id) continue;
      out.push(`${who}\t${t.id}\t${t.text || ""}`);
      n++;
    }
    if (n) ctx.log.info(`lobby titles: ${n} player(s) wear an auto-title`);
    return out;
  }

  ctx.actions.register("view", () => {
    const state = ctx.game.state();
    if (!state || !ctx.game.runsFor(state)) return { ok: false, players: [] };
    const picks = store.has(state) ? picksOf(state) : logic.oldPicks(state);
    const team = (state.teams || []).find((t) => t && t.id === state.userTeamId) || null;
    const extra = extraFor(state);
    const players = [];
    for (const id of logic.myPlayerIds(state)) {
      const p = playerById(state, id);
      if (p) players.push(logic.playerView(p, { choices: game.choices, chosen: game.chosen, pick: picks[p.id] || null, extra, earned: earnedOf(state, p) }));
    }
    const cat = catalog();
    return {
      ok: true,
      club: team ? team.name : null,
      players,
      settings: { pick: on("pick"), duels: on("duels"), multi: on("multi"), all: on("all"), custom: on("custom"), earned: on("earned"), trackers: on("trackers") },
      total: cat.titles.length,
      groups: logic.GROUPS,
      colors: cat.colors.map((c, i) => ({ i, c: c.c, g: c.g, de: c.de, en: c.en })),
      custom: customOf(state).map((c) => logic.myEntry(cat, c)),
      maxText: logic.MAX_TEXT,
      maxCustom: logic.MAX_CUSTOM,
    };
  });

  /** every Rocket League title: { q, group, color, offset, limit } -> { total, items } */
  ctx.actions.register("catalog", (q) => {
    if (!on("all")) return { ok: false, error: "off", total: 0, items: [] };
    return { ok: true, ...logic.searchCatalog(catalog(), q || {}) };
  });

  /** one of your own titles: { n?, text, color } adds or changes one */
  ctx.actions.register("customSave", (q) => {
    const state = ctx.game.state();
    if (!state || !ctx.game.runsFor(state)) return { ok: false, error: "no career" };
    if (!on("custom")) return { ok: false, error: "off" };
    const data = store.get(state);
    const r = logic.saveCustom(data.custom, q || {}, catalog());
    if (!r.ok) return r;
    data.custom = r.list;
    return { ok: true, entry: logic.myEntry(catalog(), r.entry), custom: data.custom.map((c) => logic.myEntry(catalog(), c)) };
  }, { saves: true });

  /** take one of your own titles away ({ n }); players who showed it go back to automatic */
  ctx.actions.register("customDelete", (q) => {
    const state = ctx.game.state();
    if (!state || !ctx.game.runsFor(state)) return { ok: false, error: "no career" };
    const data = store.get(state);
    const n = Number(q && q.n);
    data.custom = (Array.isArray(data.custom) ? data.custom : []).filter((c) => c.n !== n);
    const picks = picksOf(state);
    for (const [id, key] of Object.entries(picks)) if (key === logic.MY_PREFIX + n) delete picks[id];
    return { ok: true, custom: data.custom.map((c) => logic.myEntry(catalog(), c)) };
  }, { saves: true });

  ctx.actions.register("pick", (q) => {
    const state = ctx.game.state();
    if (!state || !q) return { ok: false, error: "no career" };
    const p = playerById(state, Number(q.playerId));
    if (!p || !logic.isMine(state, p)) return { ok: false, error: "not your player" };
    const key = q.key ? String(q.key) : null;
    const extra = extraFor(state);
    if (!logic.validPick(key, game.choices(p), extra, p)) return { ok: false, error: "unknown title" };
    const picks = picksOf(state);
    if (key) picks[p.id] = key;
    else delete picks[p.id];
    // the user's own title changed: the game wears its effect (or none) from now on
    if (p.id === state.userPlayerId) setTimeout(() => sendFx("picked"), 0);
    return { ok: true, player: logic.playerView(p, { choices: game.choices, chosen: game.chosen, pick: key, extra, earned: earnedOf(state, p) }) };
  }, { saves: true });

  // ---------------------------------------------------------------- careers and settings

  ctx.events.on("game:career-loaded", ({ state }) => {
    if (!state || !ctx.game.runsFor(state)) return;
    if (store.has(state)) store.get(state); // an older save's titles get small now, not at the first match
    catchUp(state);
    // an older mod's picks are taken over as soon as the career is opened
    if (!store.has(state) && Object.keys(logic.oldPicks(state)).length) picksOf(state);
  });
  // an event the game gives no title for, won: its winners get "<NAME> Champion" (hosted tournaments; the EWC
  // and others call the service below)
  // and for a bigger event the finalist and the semi-finalists too (tournaments: hosted, an organizer's or a club's)
  ctx.events.on("career:remember", (item) => {
    try {
      if (!item || !item.data || !item.data.name) return;
      const state = ctx.game.state();
      if (item.type === "tournament:placings") {
        for (const x of R.eventPlacingTitles("tournaments", item.data.id, item.data.name, item.data.prestige, item.data.places)) {
          const team = Number(x.team);
          // drafted rosters (the Captains Draft, All-Stars ...): the players of the team, not the club that carried it
          const line = item.data.lineups && item.data.lineups[team];
          if (Array.isArray(line)) {
            for (const pid of line) award(state, pid, x.title);
            continue;
          }
          // a clash of two regions: every club of the winning side is a champion
          if (Array.isArray(item.data.champions) && x.place === 1) {
            for (const id of item.data.champions) awardTeam(state, Number(id), x.title);
            continue;
          }
          if (Number.isFinite(team) && team < 90000) awardTeam(state, team, x.title); // a national team has no roster here
        }
        return;
      }
      // an older event without its placings (remembered before this version): the champion's title as before
      if (item.type !== "tournament:hosted") return;
      const champ = Number(item.data.champion);
      if (!Number.isFinite(champ) || champ >= 90000) return;
      const t = R.eventTitle("tournaments", item.data.id, item.data.name);
      if (t) awardTeam(state, champ, t);
    } catch (e) {
      ctx.log.warn("event title: " + e.message);
    }
  });

  // ---- animated effects (fx.js): earned by challenges, kept signed in the hub's data (every career), worn in game
  const FX = require("./fx");
  const fxKey = FX.keyOf();
  let fxRec = null;
  function fxData() {
    const d = ctx.data.get();
    if (!fxRec) {
      const r = FX.load(d.fx, fxKey);
      fxRec = r.rec;
      if (r.tampered) {
        ctx.log.warn("title effects: the record was changed outside the hub: it starts over");
        d.fx = FX.seal(fxRec, fxKey);
        ctx.data.save();
      }
    }
    return { d, rec: fxRec };
  }
  function fxSave() {
    const { d, rec } = fxData();
    d.fx = FX.seal(rec, fxKey);
    ctx.data.save();
  }
  const today = () => {
    const st = ctx.game.state();
    return (st && st.currentDate) || new Date().toISOString().slice(0, 10);
  };
  /** the earned titles of the effects unlocked (every career gets them: the effects are the player's). Without a notice:
   *  every new career began with "9 new titles", all of them won long ago */
  function fxTitles(state) {
    if (!state || !ctx.game.runsFor(state) || state.userPlayerId == null) return 0;
    const { rec } = fxData();
    let n = 0;
    for (const id of rec.unlocked) {
      const t = FX.titleOf(id, lang());
      if (t && award(state, state.userPlayerId, t, true)) n++;
    }
    return n;
  }
  function fxUnlocked(ids) {
    if (!ids.length) return;
    fxSave();
    const de = lang() === "de";
    const state = ctx.game.state();
    for (const id of ids) {
      const t = FX.titleOf(id, lang());
      ctx.log.info(`title effect unlocked: ${id}`);
      // a title like any other earned one: the game's notice, the Title page's "Earned" list
      if (state && t) award(state, state.userPlayerId, t);
      const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
      try {
        if (bm && typeof bm.send === "function" && t) bm.send("training-toast", { title: de ? "NEUER TITEL" : "NEW TITLE", line: t.text });
      } catch (e2) {
        /* the hub says it anyway */
      }
    }
  }
  ctx.events.on("bm:match-report", (rep) => {
    try {
      const { rec } = fxData();
      const ids = FX.fromReport(rec, rep, today());
      if (ids.length) fxUnlocked(ids);
      else fxSave();
    } catch (e) {
      ctx.log.warn("title effects (match):", e);
    }
  });
  let rankR = null;
  const rankRating = () => {
    if (rankR === null) {
      try {
        rankR = require("../ranked/rating");
      } catch (e) {
        rankR = false;
      }
    }
    return rankR || null;
  };
  ctx.events.on("ranked:game", (ev) => {
    try {
      const R2 = rankRating();
      const tier = R2 && ev && Number.isFinite(Number(ev.mmr)) ? R2.rankOf(Number(ev.mmr), Number(ev.mode) || 2).i : -1;
      const { rec } = fxData();
      fxUnlocked(FX.fromRanked(rec, { ...ev, tier }, R2 ? R2.GC1 : NaN, today()));
    } catch (e) {
      ctx.log.warn("title effects (ranked):", e);
    }
  });
  /** the career's big titles (Major, Worlds): the "Eternal" effect */
  function fxFromCareer(state) {
    if (!state || !ctx.game.runsFor(state)) return;
    const me = playerById(state, state.userPlayerId);
    if (!me) return;
    let kinds = [];
    try {
      kinds = (game.choices(me) || []).map((c) => c && c.kind).filter(Boolean);
    } catch (e) {
      kinds = [];
    }
    const { rec } = fxData();
    const ids = [];
    for (const k of kinds) ids.push(...FX.fromTitle(rec, k, today()));
    fxUnlocked(ids);
  }
  ctx.events.on("game:career-loaded", ({ state }) => {
    fxTitles(state);
    fxFromCareer(state);
  });
  ctx.events.on("game:match-finished", ({ state }) => fxFromCareer(state || ctx.game.state()));

  /** uppercase a title while keeping Rocket League's native {RankIcon} tokens intact */
  const upperKeepTokens = (s) =>
    String(s || "")
      .split(/(\{[A-Za-z0-9_]+\})/)
      .map((part) => (part.startsWith("{") && part.endsWith("}") ? part : part.toUpperCase()))
      .join("");
  /** a title line ("key\ttitle id\ttext") as Rocket League shows it: { key, text, color, glow } (hex without #), or null */
  function lookOfLine(line) {
    const [key, id, text] = String(line || "").split("\t");
    if (!key) return null;
    const cat = catalog();
    const x = cat.byId.get(id);
    const col = x ? cat.colors[x[2]] || {} : {};
    const raw = (text || (x ? String(x[1]) : "")).trim();
    if (!raw) return null;
    const shown = raw.replace(/[{}]/g, "");
    // a custom title: its own colour (the "my:" entries carry it)
    const st = ctx.game.state();
    const mine = st ? customOf(st).map((c) => logic.myEntry(cat, c)).find((c) => c.display === shown) : null;
    return { key, text: upperKeepTokens(raw), color: (mine && mine.color) || col.c || "FFFFFF", glow: (mine && mine.glow) || col.g || "" };
  }
  /** the user's own title as Rocket League shows it: { text, color, glow } (hex without #), or null */
  function ownTitle() {
    const line = linesFor([]).find((x) => x.startsWith("@you\t"));
    return line ? lookOfLine(line) : null;
  }
  /** the effect of the title the user shows: an effect title (earned by a challenge) or an own title with one */
  function shownFx(t) {
    if (!t) return null;
    const plain = String(t.text || "").replace(/[{}]/g, "");
    const { rec } = fxData();
    for (const id of rec.unlocked) {
      const e = FX.byId(id);
      if (e && (plain === e.title.de || plain === e.title.en)) return id;
    }
    const st = ctx.game.state();
    const mine = st ? customOf(st).map((c) => logic.myEntry(catalog(), c)).find((c) => String(c.display).toUpperCase() === plain) : null;
    return mine && mine.fx && mine.fx !== "none" && rec.unlocked.includes(mine.fx) ? mine.fx : null;
  }
  let fxSaid = null; // the title the log last said "no effect" for (once each)
  // the match's title lines as the game wrote them for Rocket League (its export goes through our hook)
  let matchLines = [];
  let ownCall = false;
  let sendTimer = null;
  /** the match the titles are for: the hub may restart Rocket League for it, the new game then gets them again (bm.js) */
  const forMatch = () => {
    const st = ctx.game.state();
    return st && st.pendingMatch != null ? { match: Number(st.pendingMatch) } : {};
  };
  /**
   * What Rocket League's title rows get from our BakkesMod plugin (the "title-fx" command, before every match and
   * on a pick): every player of the match with the title the hub gave him, held in place ("hold": Rocket League
   * puts the title equipped in Rocket League back now and then, opening the scoreboard does, and the titles
   * flickered between the two with the equipped one's colour), the user's own with its effect when it has one.
   */
  function sendFx(why) {
    const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    if (!bm || typeof bm.send !== "function") return false;
    const lines = matchLines.length ? matchLines : linesFor([]);
    const looks = lines.map(lookOfLine).filter(Boolean);
    // the user first (at most 16 go)
    looks.sort((a, b) => (a.key === "@you" ? -1 : b.key === "@you" ? 1 : 0));
    const mine = looks.find((t) => t.key === "@you") || null;
    const fx = on("fxInGame") ? shownFx(mine) : null;
    const list = on("holdInGame")
      ? looks.slice(0, 16).map((t) => ({ key: t.key, text: t.text, fx: t.key === "@you" && fx ? fx : "hold", color: "#" + t.color, glow: t.glow ? "#" + t.glow : "" }))
      : fx
        ? [{ key: "@you", text: mine.text, fx, color: "#" + mine.color, glow: mine.glow ? "#" + mine.glow : "" }]
        : [];
    try {
      bm.send("title-fx", { ...forMatch(), on: list.length > 0, list });
      if (fx) ctx.log.info(`title effects: ${fx} on "${mine.text}", ${list.length} title(s) held (${why})`);
      else {
        if (list.length) ctx.log.info(`titles in Rocket League: ${list.length} held (${why})`);
        if (on("fxInGame") && fxSaid !== (mine ? mine.text : "")) {
          fxSaid = mine ? mine.text : "";
          ctx.log.info(`title effects: none in Rocket League (${mine ? `your title "${mine.text}" has no effect` : "your title was not found"}; ${why})`);
        }
      }
      return true;
    } catch (e) {
      return false;
    }
  }
  const safeLook = (l) => {
    try {
      return lookOfLine(l);
    } catch (e) {
      return null;
    }
  };
  /** co-op: [{ key, text, color, glow, fx }] -> our plugin's title rows (hold, or the effect) */
  function sendLooks(list, why) {
    const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
    if (!bm || typeof bm.send !== "function" || !Array.isArray(list)) return false;
    const hold = on("holdInGame");
    const fxOn = on("fxInGame");
    const seen = new Set();
    const out = [];
    for (const t of list) {
      if (!t || typeof t.key !== "string" || !t.key || seen.has(t.key) || !t.text) continue;
      seen.add(t.key);
      const fx = fxOn && typeof t.fx === "string" && t.fx ? t.fx : null;
      if (!fx && !hold) continue;
      out.push({ key: t.key, text: String(t.text), fx: fx || "hold", color: "#" + String(t.color || "FFFFFF").replace(/^#/, ""), glow: t.glow ? "#" + String(t.glow).replace(/^#/, "") : "" });
      if (out.length >= 16) break;
    }
    try {
      bm.send("title-fx", { ...forMatch(), on: out.length > 0, list: out });
      ctx.log.info(`titles in Rocket League (co-op): ${out.length} held${out.some((x) => x.fx !== "hold") ? `, effects: ${out.filter((x) => x.fx !== "hold").map((x) => `${x.key} ${x.fx}`).join(", ")}` : ""} (${why || "co-op"})`);
      return true;
    } catch (e) {
      return false;
    }
  }
  /** the game wrote the match's title lines (main.js exportTitles, through our hook): sent a moment later */
  function linesWritten(lines) {
    if (ownCall || !Array.isArray(lines)) return;
    matchLines = lines.filter((l) => typeof l === "string" && l.split("\t").length >= 2);
    if (sendTimer) clearTimeout(sendTimer);
    sendTimer = setTimeout(() => {
      sendTimer = null;
      sendFx("the match's titles");
    }, 300);
    if (sendTimer.unref) sendTimer.unref();
  }
  ctx.events.on("game:match-starting", () => sendFx("match"));

  ctx.actions.register("fxView", () => {
    const { rec } = fxData();
    const t = ownTitle();
    // what Rocket League gets now: the user's title as it shows there and its effect (the page says so too)
    return { ok: true, effects: FX.view(rec, lang(), typeof ctx.t === "function" ? (o) => ctx.t(o) : null), inGame: on("fxInGame"), shown: t ? t.text : null, shownFx: shownFx(t) };
  });
  // the Objectives page (the game's own screen) shows the challenges as one group: synchronous, so in the snapshot
  ctx.ui.snapshot(() => {
    try {
      const { rec } = fxData();
      return { fx: FX.view(rec, lang(), typeof ctx.t === "function" ? (o) => ctx.t(o) : null) };
    } catch (e) {
      return null;
    }
  });

  // ---- co-op: the title lines go over the link (coop plugin), so everybody in the match sees everybody's title
  /** the lines Rocket League's titles file takes for these players ("key\ttitle id\ttext"; the user is "@you") */
  function linesFor(ids) {
    const state = ctx.game.state();
    // the engine's export (the one our engine:matchTitleLines hook wraps, so the picks are in it): main.js's `engine`.
    // league.js has no top-level matchTitleLines (it is an arrow in its exports), so "league" finds nothing there:
    // that left the user's own title, and with it the title's effect in Rocket League, empty.
    const engine = ctx.game.get("main", "engine");
    const fn = engine && typeof engine.matchTitleLines === "function" ? (s, l) => engine.matchTitleLines(s, l) : ctx.game.get("league", "matchTitleLines");
    if (!state || typeof fn !== "function") return [];
    const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite);
    if (!list.includes(state.userPlayerId)) list.push(state.userPlayerId);
    ownCall = true; // not the game's export: the match's lines stay as the game wrote them
    try {
      const out = fn(state, list);
      return Array.isArray(out) ? out.filter((l) => typeof l === "string" && l.split("\t").length >= 2) : [];
    } catch (e) {
      ctx.log.warn("title lines failed:", e);
      return [];
    } finally {
      ownCall = false;
    }
  }
  /** the title file of the game's BakkesMod plugin, written like the game writes it (main.js exportTitles) */
  function writeLines(lines) {
    const file = ctx.game.get("main", "bmDataFile");
    const at = typeof file === "function" ? file("titles.txt") : null;
    if (!at) return false;
    const fs = require("fs");
    const path = require("path");
    const clean = [];
    const seen = new Set();
    for (const l of Array.isArray(lines) ? lines : []) {
      if (typeof l !== "string") continue;
      const parts = l.replace(/[\r\n]/g, " ").split("\t");
      const key = String(parts[0] || "").trim();
      if (!key || seen.has(key) || parts.length < 2) continue;
      seen.add(key);
      clean.push([key, String(parts[1] || "").slice(0, 80), String(parts[2] || "").slice(0, 80)].join("\t"));
    }
    try {
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, "// key\ttitle id\ttext (empty: the game's own)\n" + clean.join("\n") + "\n", "utf8");
      return true;
    } catch (e) {
      ctx.log.warn("titles not written:", e);
      return false;
    }
  }

  ctx.services.provide("titles", {
    version: 1,
    /** the title lines of these players (and the user) as the game's titles file takes them; [] without a career */
    linesFor: (ids) => linesFor(ids),
    /** the user's own title line without its key: "title id\ttext", or null when the user shows none */
    ownLine: () => {
      const l = linesFor([]).find((x) => x.startsWith("@you\t"));
      return l ? l.slice(5) : null;
    },
    /** the key a player's name has in the titles file */
    keyOf: (name) => {
      try {
        return game.keyOf(String(name || "")) || null;
      } catch (e) {
        return null;
      }
    },
    /** write the game's titles file (co-op: the lines of everybody in the match) */
    writeLines: (lines) => writeLines(lines),
    /** co-op: how these title lines look in Rocket League: [{ key, text, color, glow }] (hex without #) */
    looks: (lines) => (Array.isArray(lines) ? lines : []).map((l) => safeLook(l)).filter(Boolean),
    /** co-op: the user's own title as it shows, with its effect when it has one: { text, color, glow, fx } or null */
    ownLook: () => {
      const t = ownTitle();
      if (!t) return null;
      const fx = on("fxInGame") ? shownFx(t) : null;
      return { text: t.text, color: t.color, glow: t.glow || "", fx: fx || null };
    },
    /**
     * co-op: the titles of everybody in the match to our plugin, held in place, effects where they have one ("@you"
     * is this game's player). Without this the friends saw a player's title from Rocket League instead of the hub's,
     * and no effect at all (the owner: "with heartbeat, the others saw my real title").
     */
    sendLooks: (list, why) => sendLooks(list, why),
    /** give a player a title: { code, text, look, rank, src } (rewards.js); false when they have it already */
    award: (state, pid, t) => award(state, pid, t),
    /** give every player of a club a title */
    awardTeam: (state, teamId, t) => awardTeam(state, teamId, t),
    /** a ranked season's end for a player, stored small: how many titles and tracker colours are new */
    awardSeason: (state, pid, season, level, positions) => awardSeason(state, pid, season, level, positions),
    /** the titles of a ranked season end (rewards.js seasonTitles) */
    seasonTitles: (season, level, positions) => R.seasonTitles(season, level, positions),
    /** a won event's title (rewards.js eventTitle) */
    eventTitle: (source, id, name) => R.eventTitle(source, id, name),
    /**
     * The reward card of a ranked season: every reward with its title and its tracker colour as they look, a
     * tracker of the user's as the sample ("TORE: 72" in that colour), and whether it is reached.
     */
    seasonRewards: (season, level, positions) => {
      if (!on("earned")) return null;
      const state = ctx.game.state();
      const u = state && state.userPlayerId != null ? playerById(state, state.userPlayerId) : null;
      const sample = on("trackers") && u ? R.trackerSample(statsOf(u), lang()) : null;
      const paint = (look) => {
        const e = entryOf({ code: "x", text: "", look });
        return { color: e.color, glow: e.glow };
      };
      return {
        sample,
        rows: R.seasonRewards(season, level, positions).map((r) => ({ id: r.id, level: r.level, title: r.title ? { text: r.title, ...paint(r.color) } : null, tracker: on("trackers") ? paint(r.color) : null, need: r.need, got: r.got })),
      };
    },
    /** what a ranked season gives, in the titles' colours, for the ranked screen */
    seasonPreview: (season, level, positions) =>
      on("earned")
        ? R.seasonPreview(season, level, positions).map((x) => {
            const e = entryOf({ code: x.id, text: x.text, look: x.look });
            return { id: x.id, text: x.text, color: e.color, glow: e.glow, need: x.need, got: x.got };
          })
        : [],
  });

  ctx.settings.onChange(({ key }) => {
    if (key !== "duels") return;
    syncKinds();
    catchUp(ctx.game.state());
  });

  return {
    dispose() {
      if (removeKinds) removeKinds();
      removeKinds = null;
    },
  };
};
