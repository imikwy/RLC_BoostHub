"use strict";

/**
 * The recorded seasons in the game: what the game asks in a historical career is answered by season.js.
 *
 * Every hook here is put in when a historical career is loaded (or made) and taken out again when another career is
 * open, so a normal career never runs through any of this. A hook whose own code fails must not let the game's own
 * function run on a historical save (it would draw a 2027 season over it): `own` logs it and gives a harmless answer.
 */

const season = require("./season");
const squads = require("./squads");
const rosters = require("./rosters");
const arenas = require("./arenas");
const slim = require("./slim");
const regions = require("./regions");
const pictures = require("./pictures");
const records = require("./records");

const isH = (state) => !!(state && typeof state === "object" && state.historical);
/** how many steps below the picked difficulty the bots of a season play ("bots of the time") */
const ERA_DROP = [4, 4, 3, 3, 2, 2, 2, 2, 1, 1];

/** is an event one the user's club could play: its own region or an international one */
function inRegion(state, event) {
  if (!event) return false;
  const team = (state.teams || []).find((t) => t.id === state.userTeamId);
  const region = (team && team.region) || state.userRegion;
  if (event.region && event.region !== "world") return event.region === region;
  const slots = event.regionSlots;
  return !slots || Object.hasOwn(slots, region) || (/^apac[ns]$/.test(region) && Object.hasOwn(slots, "apac"));
}

module.exports = function makeHooks(ctx) {
  const log = ctx.log;
  const league = (name) => ctx.game.get("league", name);
  let off = [];
  let told = new Set();

  /** the game's own functions the seasons use, and its fixtures by id (read once for a step) */
  function native(state) {
    let byId = null;
    return {
      ev: league("ev"),
      makeCustomPlayer: league("makeCustomPlayer"),
      wageFor: league("wageFor"),
      makeRand: league("makeRand"),
      budget: league("budgetForBaseline"),
      fixtures: () => (byId = byId || new Map((state.fixtures || []).map((f) => [f.id, f]))),
    };
  }

  const own = (name, fn, fallback) => {
    try {
      return fn();
    } catch (e) {
      const line = `${name}: ${(e && e.stack) || e}`;
      if (!told.has(line)) log.error("historical career, " + line);
      told.add(line);
      return typeof fallback === "function" ? fallback() : fallback;
    }
  };

  /** answer(state, args, next) for historical careers; the game's own function for every other one */
  function hook(id, answer, fallback) {
    if (!ctx.hooks.has(id)) {
      log.warn(`game part not found: ${id}`);
      return;
    }
    const name = id.split(":")[1];
    off.push(ctx.hooks.around(id, (next, ...args) => (isH(args[0]) ? own(name, () => answer(args[0], args, next), typeof fallback === "function" ? () => fallback(args, next) : fallback) : next(...args)), { anyCareer: true, priority: 900 }));
  }
  /** the game's answer first or in between: its own errors are the game's */
  function wrap(id, fn) {
    if (!ctx.hooks.has(id)) return log.warn(`game part not found: ${id}`);
    off.push(ctx.hooks.around(id, (next, ...args) => (isH(args[0]) ? fn(next, args) : next(...args)), { anyCareer: true, priority: 900 }));
  }

  // ---- looking people and clubs up: these seasons have up to 500 clubs and 3000 players, the game walks its lists
  let index = { players: null, teams: null, byPlayer: new Map(), byTeam: new Map() };
  function quick(kind, list, id, next) {
    const map = kind === "players" ? index.byPlayer : index.byTeam;
    if (index[kind] === list) {
      const at = map.get(id);
      const hit = at === undefined ? null : list[at];
      if (hit && hit.id === id) return hit;
    }
    // (moved, added or another list: found the game's way, then the list is read anew)
    const slow = next();
    if (slow) {
      index[kind] = list;
      map.clear();
      for (let i = list.length - 1; i >= 0; i--) if (list[i]) map.set(list[i].id, i);
    }
    return slow;
  }

  /**
   * An event of yours (your region, or international) is over: prize money, news, the board, followers, morale and the
   * MVP come from the game's own finishEvent. The season engine has done the order, the points and the titles already.
   */
  let finishing = null;
  function finish(state, e, rand) {
    if (!season.titleOf(e) || !(e.standings || []).length) return;
    const all = e.standings;
    finishing = e;
    try {
      const before = new Set((state.news || []).map((n) => n.id));
      league("finishEvent")(state, e, rand);
      e.standings = all; // (the game places the 16 of its own events; ours keep everybody)
      if (!all[0].points) {
        const won = (state.news || []).find((n) => !before.has(n.id) && n.eventId === e.id && n.data && n.data.kind === "title");
        if (won) won.body = ctx.t({ de: "{c} gewinnt {e}.", en: "{c} have taken {e}." }, { c: ((state.teams || []).find((t) => t.id === e.championId) || {}).name || "", e: e.name });
      }
    } finally {
      finishing = null;
    }
  }

  let selling = 0; // a club with three players may sell while somebody can take the place

  /** a season's clubs, players and calendar */
  function start(state, id = 1000) {
    regions.join(state);
    try {
      season.begin(state, id, native(state));
    } finally {
      regions.split(state);
    }
    const moves = state.historical.moves;
    delete state.historical.moves;
    if (moves && moves.length) own("news of the off-season", () => league("pushInbox")(state, { type: "transfer_done", title: ctx.t({ de: "Die Off-Season: wer wohin ging", en: "The off-season: who went where" }), body: moves.map((m) => `${m.name} (${m.rating}): ${m.from} → ${m.to}`).join("\n") }));
    return state.events;
  }

  /** crests and faces for whoever has none yet */
  const dress = (state) => pictures.dress(state, (records.eraOf(state) || {}).key);

  function attach() {
    if (off.length) return;
    told = new Set();
    log.info("historical career: its seasons are on");

    off.push(ctx.hooks.around("league:playerById", (next, state, id) => (isH(state) && Array.isArray(state.players) ? quick("players", state.players, id, () => next(state, id)) : next(state, id)), { anyCareer: true, priority: 1000 }));
    off.push(ctx.hooks.around("league:teamById", (next, state, id) => (isH(state) && Array.isArray(state.teams) ? quick("teams", state.teams, id, () => next(state, id)) : next(state, id)), { anyCareer: true, priority: 1000 }));

    // the calendar
    hook("league:startSeasonEvents", (state, [, , id]) => start(state, id), () => []);
    const step = (state, [, rand]) =>
      regions.together(state, () => {
        const over = season.progress(state, native(state));
        const mine = regions.userRegion(state);
        const roll = typeof rand === "function" ? rand : league("makeRand")(Number(String(state.currentDate).replaceAll("-", "")));
        for (const e of over) if (regions.isWorld(e) || e.region === mine) own("the end of an event", () => finish(state, e, roll));
        slim.slimEvents(state);
      });
    // while the game's finishEvent runs for one of ours: our order and points, no second title, no other regions
    if (ctx.hooks.has("league:eventPlacings")) off.push(ctx.hooks.around("league:eventPlacings", (next, e, ...rest) => (finishing && e === finishing ? finishing.standings.slice(0, 32).map((r) => r.teamId) : next(e, ...rest)), { anyCareer: true, priority: 900 }));
    wrap("league:bankPoints", (next, args) => (finishing ? undefined : next(...args)));
    wrap("league:shadowRegions", (next, args) => undefined);
    if (ctx.hooks.has("titles:award")) off.push(ctx.hooks.around("titles:award", (next, s, ...rest) => (isH(s) ? 0 : next(s, ...rest)), { anyCareer: true, priority: 900 }));
    wrap("league:prizeOf", (next, args) => {
      const [s, e, place] = args;
      const plan = season.planOf(s, e);
      if (!plan) return next(...args);
      return ((plan.prizes || []).find((p) => place >= p[0] && place <= p[1]) || [0, 0, 0])[2];
    });
    // a regional event is judged by itself: the game's rule counts the Opens of a split together
    wrap("league:judgeEvent", (next, args) => {
      const [s, e] = args;
      if (!e || e.kind !== "open") return next(...args);
      const had = s.realism;
      s.realism = 0;
      try {
        return next(...args);
      } finally {
        s.realism = had;
      }
    });
    hook("league:progressEvents", step);
    hook("league:drawDueEvents", step);
    wrap("league:processDueFixtures", (next, args) => regions.together(args[0], () => next(...args)));
    // the scene talks about your region and the international events, as in every career
    wrap("league:socialAfterMatch", (next, args) => {
      const s = args[0];
      const f = args.find((x) => x && typeof x === "object" && x.homeId != null && "eventId" in x);
      const e = f && (s.events || []).find((x) => x.id === f.eventId);
      if (e && !regions.isWorld(e) && e.region !== regions.userRegion(s)) return undefined;
      return next(...args);
    });
    hook("league:scheduleDuels", () => undefined);
    hook("league:scheduleWorldCup", () => null, null);
    hook("league:worldCupDone", () => true, true);
    hook("league:seedFreeAgents", () => 0, 0);
    hook("league:dropOldFreeAgents", () => undefined);
    hook("league:maybeComeback", () => null, null);
    hook("league:signComeback", () => null, null);
    wrap("league:seasonComplete", (next, args) => {
      const s = args[0];
      if (s.historical.endDate && s.currentDate < s.historical.endDate) return false;
      return regions.together(s, () => next(...args));
    });
    wrap("league:startNextSeason", (next, args) => {
      const s = args[0];
      if (!season.nextAvailable(s)) {
        if (!s.historical.timelineEndNoticed) {
          s.historical.timelineEndNoticed = true;
          own("end of the records", () => league("pushInbox")(s, { type: "board", title: ctx.t({ de: "Das Ende der Aufzeichnung", en: "The end of the records" }), body: ctx.t(END) }));
        }
        return ctx.t(END);
      }
      const was = s.season;
      regions.together(s, () => season.keepPlaces(s));
      rosters.remember(s);
      const away = s.regionEvents;
      const out = next(...args);
      if (s.season !== was)
        own("tidy the save", () => {
          // (the game keeps only the regional events between your first and last one)
          const h = (s.seasonHistory || []).find((x) => x.season === was);
          if (h) {
            h.regionEvents = away;
            h.label = (records.read().eras[was - 1] || {}).label;
          }
          slim.slimSeason(s);
        });
      if (s.season !== was) ctx.events.emit("historical:season", { state: s, from: was });
      return out;
    });

    // series: sets of best-of-sevens and fixed game counts
    if (ctx.hooks.has("league:lengthenWorldsFinal")) off.push(ctx.hooks.around("league:lengthenWorldsFinal", (next, event, ...rest) => (event && event.key ? undefined : next(event, ...rest)), { anyCareer: true, priority: 900 }));
    if (ctx.hooks.has("league:seriesOver")) off.push(ctx.hooks.around("league:seriesOver", (next, f, ...rest) => (f && f.historicalGames ? (f.games || []).length >= f.historicalGames : next(f, ...rest)), { anyCareer: true, priority: 900 }));
    wrap("league:updateFutureSeriesLengths", (next, args) => {
      const s = args[0];
      s.historical.useSeriesPreset = true;
      const keep = [];
      for (const e of s.events || []) {
        for (const slot of e.slots || []) if (slot.sets || slot.winner != null || slot.seriesIds) keep.push([slot, slot.bestOf, slot.fixtureId]);
      }
      const byId = new Map((s.fixtures || []).map((f) => [f.id, f]));
      const lengths = keep.map(([slot, n, f]) => [slot, n, byId.get(f), byId.get(f) && byId.get(f).bestOf]);
      const out = next(...args);
      for (const [slot, n, f, fn] of lengths) {
        slot.bestOf = n;
        if (f) f.bestOf = fn;
      }
      for (const f of s.fixtures || []) if (f.historicalGames && !f.played) f.historicalGames = f.bestOf;
      return out;
    });

    // a qualifier counts for nobody's season: the same way the game keeps a national team's matches out of it
    if (ctx.hooks.has("league:withIntlStats"))
      off.push(
        ctx.hooks.around(
          "league:withIntlStats",
          (next, s, f, lineups, ...rest) => {
            if (!isH(s) || !f || !f.qualifier) return next(s, f, lineups, ...rest);
            const ids = new Set((lineups || []).flat());
            const kept = (s.players || []).filter((p) => p && p.season && ids.has(p.id)).map((p) => [p, p.season]);
            for (const [p, was] of kept) p.season = { ...was };
            try {
              return next(s, f, lineups, ...rest);
            } finally {
              for (const [p, was] of kept) p.season = was;
            }
          },
          { anyCareer: true, priority: 900 }
        )
      );
    else log.warn("game part not found: league:withIntlStats (qualifiers count for the stats)");

    // squads and the transfer windows of the time
    wrap("league:autoLineup", (next, args) => {
      const [s, team] = args;
      if (!team || !team.lineup || !team.lineup.length) return next(...args);
      // (a club plays with the three it had, not with the best three of its squad; a transfer of yours changes that)
      return own("autoLineup", () => squads.lineupFrom(team.lineup, league("availableIds")(s, team)), () => next(...args));
    });
    hook("league:transferWindow", (state, [, date]) => season.transferWindow(state, date || state.currentDate), { open: false, kind: "closed", nextOpens: null });
    hook("league:transferWindows", (state) => season.windows(state).map((w) => ({ ...w })), () => []);
    hook("league:windowKey", (state, [, date]) => season.windowKey(state, date || state.currentDate), null);
    hook("league:signedThisWindow", (state, [, p]) => {
      if (!p || !p.signedDate) return false;
      const key = season.windowKey(state, state.currentDate);
      return key !== null && key === season.windowKey(state, p.signedDate);
    }, false);
    wrap("league:completeTransfer", (next, args) => {
      const [s, p, from, to, , , , rand] = args;
      const region = s.userRegion;
      own("a transfer of yours", () => squads.remember(s, p, from, to));
      const need = from && from.id !== s.userTeamId && from.id >= 0 ? from : null;
      const second = need && need.playerIds.length <= 3 && need.playerIds.includes(p.id) ? own("somebody for the seller", () => squads.replacement(s, need, p, native(s), true), null) : null;
      const lineup = need ? [...(need.lineup || [])] : null;
      const out = next(...args);
      const now = regions.userRegion(s);
      if (now && now !== region && !s.historical.joined) {
        // you moved to another region: its events are yours now
        s.userRegion = now;
        regions.together(s, () => undefined);
      }
      // the seller of a squad of three signs somebody at once: every club can put a team out
      if (second) {
        next(s, second, null, need, 0, 1, league("wageFor")(second, s), rand);
        need.lineup = squads.lineupFrom(lineup, need.playerIds);
      }
      return out;
    });
    wrap("league:rosterMin", (next, args) => (selling ? 2 : next(...args)));
    const sale = (sellerOf) => (next, args) => {
      const s = args[0];
      const target = sellerOf(s, args);
      const seller = target && (s.teams || []).find((t) => t.id === target.teamId);
      const may = seller && seller.id !== s.userTeamId && seller.playerIds.length <= 3 && own("somebody for the seller", () => squads.replacement(s, seller, target, null, false), false);
      if (may) selling++;
      try {
        return next(...args);
      } finally {
        if (may) selling--;
      }
    };
    const find = (s, id) => (s.players || []).find((p) => p.id === id);
    wrap("league:makeOffer", sale((s, a) => find(s, a[1])));
    wrap("league:resolveOfferOut", (next, args) => sale((s, a) => find(s, a[1] && a[1].playerId))(next, args));

    // objectives, the board: only events of your region
    hook("league:eventTargetFor", (state, args, next) => (inRegion(state, args[1]) ? next(...args) : null), null);
    wrap("league:buildObjectives", (next, args) => {
      const s = args[0];
      return next({ ...s, events: (s.events || []).filter((e) => inRegion(s, e)) }, ...args.slice(1));
    });
    wrap("league:careerChatNewClub", (next, args) => {
      const s = args[0];
      if (s.objectives && s.objectives.season === s.season) {
        own("new objectives", () => {
          const groups = s.objectives.groups;
          const known = new Set(groups.map((g) => g.key));
          const left = new Set((s.events || []).filter((e) => e.stage !== "done" && e.endDate >= s.currentDate).map((e) => e.id));
          for (const g of league("buildObjectives")(s).groups) if (left.has(g.eventId) && !known.has(g.key)) groups.push(g);
        });
      }
      return next(...args);
    });

    // bots of the time: in the early seasons everybody played a few steps below today
    if (ctx.hooks.has("league:botRating"))
      off.push(
        ctx.hooks.around(
          "league:botRating",
          (next, rating, difficulty, ...rest) => {
            const s = ctx.game.state();
            const drop = isH(s) && s.historical.eraBots ? ERA_DROP[(s.season || 1) - 1] || 0 : 0;
            return next(rating, drop ? { botShift: ((difficulty && difficulty.botShift) || 0) - drop * 10 } : difficulty, ...rest);
          },
          { anyCareer: true, priority: 900 }
        )
      );

    // the arenas of the time
    if (ctx.hooks.has("main:seriesArenas"))
      off.push(
        ctx.hooks.around(
          "main:seriesArenas",
          (next, fixture, ...rest) => {
            const s = ctx.game.state();
            if (!isH(s) || !fixture || fixture.kickoff || fixture.eventId == null || ctx.settings.get("arenas") === false) return next(fixture, ...rest);
            const list = own("arenas", () => arenas.seriesFor(s, fixture, league("makeRand")), null);
            return list && list.length ? list : next(fixture, ...rest);
          },
          { anyCareer: true, priority: 900 }
        )
      );
  }

  function detach() {
    if (!off.length) return;
    for (const f of off) if (typeof f === "function") f();
    off = [];
    index = { players: null, teams: null, byPlayer: new Map(), byTeam: new Map() };
    log.info("historical career: closed, its seasons are off");
  }

  const END = {
    de: "Hier endet die aufgezeichnete RLCS. Deine Ergebnisse, Titel und Statistiken bleiben im Spielstand und lassen sich weiter ansehen.",
    en: "The recorded RLCS ends here. Your results, titles and stats stay in the save, you can still look at all of them.",
  };

  // the game has photos of its own players only; a pro of a recorded season is the same person
  if (ctx.hooks.has("league:photoFor")) ctx.hooks.around("league:photoFor", (next, p, ...rest) => (p && p.gamePhoto && !p.customPhoto ? p.gamePhoto : next(p, ...rest)), { anyCareer: true, priority: 900 });
  else log.warn("game part not found: league:photoFor");

  // the titles of these seasons carry their own words ("Rival Series Season 5 Europe Champion")
  if (ctx.hooks.has("titles:describe"))
    ctx.hooks.around(
      "titles:describe",
      (next, t, ...rest) => {
        if (!t || !t.label || !/^historical:/.test(String(t.id))) return next(t, ...rest);
        const kind = next({ k: t.k, y: t.y }, ...rest);
        return { key: `id:${t.id}`, id: kind ? kind.id : t.id, text: t.label, display: t.label, kind: t.k, year: t.y };
      },
      { anyCareer: true, priority: 900 }
    );

  // an old save first: before the game brings it up to date
  if (ctx.hooks.has("league:migrateState"))
    ctx.hooks.around(
      "league:migrateState",
      (next, state, ...rest) => {
        if (!isH(state)) return next(state, ...rest);
        attach();
        own("load", () => {
          delete state.historical.joined; // (a save written in the middle of a step)
          if (regions.together(state, () => season.upgrade(state, native(state)))) log.info("a career of the first RLCS History: its season starts again with the new records");
          for (const p of state.players || []) if (p.historyKey && p.nation) p.nation = records.nationOf(p.nation);
          if (season.markQualifiers(state)) log.info("the qualifiers of this career are marked: from now on they count for no stats and records");
        });
        return next(state, ...rest);
      },
      { anyCareer: true, priority: 900 }
    );
  ctx.events.on("game:career-loaded", ({ state }) => (isH(state) ? attach() : detach()));
  ctx.events.on("game:career-closed", detach);

  return { attach, detach, start, dress, native, isH, inRegion, own, END, attached: () => off.length > 0 };
};
module.exports.inRegion = inRegion;
module.exports.isH = isH;
