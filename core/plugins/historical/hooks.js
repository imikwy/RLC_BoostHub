"use strict";

/**
 * The season engine in the game: what the game asks in a historical career is answered by engine/history.js.
 *
 * Every hook here is put in when a historical career is loaded (or made) and taken out again when another career is
 * open, so a normal career never runs through any of this. A hook whose own code fails must not let the game's own
 * function run on a historical save (it would draw a 2027 season over it): `own` logs it and gives a harmless answer.
 */

const history = require("./engine/history");
const arenas = require("./engine/arenas");
const slim = require("./slim");
const regions = require("./regions");
const titles = require("./engine/titles");
const data = require("./engine/data");

/** what an event pays against 2026, by season: the prize pools grew from $55,000 in Season 1 to millions (estimates) */
const PRIZE = [0.15, 0.25, 0.4, 0.4, 0.45, 0.5, 0.6, 0.6, 0.4, 0.8];

const isH = (state) => !!(state && typeof state === "object" && state.historical);
/** how many steps below the picked difficulty the bots of a season play ("bots of the time") */
const ERA_DROP = [4, 4, 3, 3, 2, 2, 2, 2, 1, 1];

/** is an event one the user's club could play: its own region or an international one */
function inRegion(state, event) {
  if (!event || event.qualificationSkipped) return false;
  const team = (state.teams || []).find((t) => t.id === state.userTeamId);
  const region = (team && team.region) || state.userRegion;
  if (event.region) return event.region === "world" || event.region === region;
  const slots = event.regionSlots;
  return !slots || Object.hasOwn(slots, region) || (/^apac[ns]$/.test(region) && Object.hasOwn(slots, "apac"));
}

module.exports = function makeHooks(ctx) {
  const log = ctx.log;
  const league = (name) => ctx.game.get("league", name);
  let off = [];
  let told = new Set();

  /** the game's own functions the season engine uses */
  function native() {
    const names = ["ev", "makeCustomPlayer", "teamById", "playerById", "wageFor", "addDays", "refuseAllOffersFor", "completeTransfer", "pushInbox"];
    const n = Object.fromEntries(names.map((k) => [k, league(k)]));
    return { ...n, createFixture: league("createEventFixture"), budget: league("budgetForBaseline"), rosterMax: Number(league("ROSTER_MAX")) || 7 };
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
    const league_ = e.division === "rlcs" || e.division === "rlrs";
    const trophy = !!titles.titleFor(data.history().eras[state.season - 1], e);
    if (e.qualificationSkipped || e.status === "cancelled" || (!trophy && !league_) || !(e.standings || []).length) return;
    const points = new Map(e.standings.map((r) => [r.teamId, r.points]));
    finishing = e;
    try {
      if (trophy) {
        const before = new Set((state.news || []).map((n) => n.id));
        const all = e.standings;
        league("finishEvent")(state, e, rand);
        // (the game places the 16 of its own events; ours keep everybody)
        const prize = new Map((e.standings || []).map((r) => [r.teamId, r.prize || 0]));
        e.standings = all.map((r) => ({ ...r, points: points.get(r.teamId) || 0, prize: prize.get(r.teamId) || 0 }));
        if (!e.standings[0].points) {
          const won = (state.news || []).find((n) => !before.has(n.id) && n.eventId === e.id && n.data && n.data.kind === "title");
          if (won) won.body = ctx.t({ de: "{c} gewinnt {e}.", en: "{c} have taken {e}." }, { c: ((state.teams || []).find((t) => t.id === e.championId) || {}).name || "", e: e.name });
        }
      } else for (const f of ["judgeEvent", "managersAfterEvent", "standingAfterEvent"]) league(f)(state, e, rand);
    } finally {
      finishing = null;
    }
  }

  let selling = 0; // a club with three players may sell while somebody can take the place

  /** a season's clubs, players and calendar */
  function start(state, records, id = 1000) {
    regions.join(state);
    try {
      history.startSeason(state, id, native(), records);
    } finally {
      regions.split(state);
    }
    return state.events;
  }

  /** the crests and photos that are there by now, on everybody (all regions, earlier seasons) */
  const dress = (state) => regions.together(state, () => history.applyArtwork(state, data.history()));

  function attach() {
    if (off.length) return;
    told = new Set();
    log.info("historical career: its seasons are on");

    off.push(ctx.hooks.around("league:playerById", (next, state, id) => (isH(state) && Array.isArray(state.players) ? quick("players", state.players, id, () => next(state, id)) : next(state, id)), { anyCareer: true, priority: 1000 }));
    off.push(ctx.hooks.around("league:teamById", (next, state, id) => (isH(state) && Array.isArray(state.teams) ? quick("teams", state.teams, id, () => next(state, id)) : next(state, id)), { anyCareer: true, priority: 1000 }));

    // the calendar
    hook("league:startSeasonEvents", (state, [, , id]) => start(state, undefined, id), () => []);
    const step = (state, [, rand]) =>
      regions.together(state, () => {
        const over = new Set((state.events || []).filter((e) => e.stage === "done"));
        history.progress(state, native());
        const era = data.history().eras[state.season - 1];
        const mine = regions.userRegion(state);
        const roll = typeof rand === "function" ? rand : league("makeRand")(Number(String(state.currentDate).replaceAll("-", "")));
        for (const e of state.events || []) if (e.stage === "done" && !over.has(e) && (regions.isWorld(e) || e.region === mine)) own("the end of an event", () => finish(state, e, roll));
        slim.slimEvents(state, (e) => titles.titleFor(era, e));
      });
    // while the game's finishEvent runs for one of ours: our order and points, no second title, no other regions
    if (ctx.hooks.has("league:eventPlacings")) off.push(ctx.hooks.around("league:eventPlacings", (next, e, ...rest) => (finishing && e === finishing ? finishing.standings.slice(0, 32).map((r) => r.teamId) : next(e, ...rest)), { anyCareer: true, priority: 900 }));
    wrap("league:bankPoints", (next, args) => (finishing ? undefined : next(...args)));
    wrap("league:shadowRegions", (next, args) => undefined);
    if (ctx.hooks.has("titles:award")) off.push(ctx.hooks.around("titles:award", (next, s, ...rest) => (isH(s) ? 0 : next(s, ...rest)), { anyCareer: true, priority: 900 }));
    wrap("league:prizeOf", (next, args) => {
      const [s, e] = args;
      if (e && (e.noTitle || e.qualifier)) return 0;
      return Math.round((Number(next(...args)) || 0) * (PRIZE[(s.season || 1) - 1] ?? 1));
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
      if (!history.nextAvailable(s)) {
        if (!s.historical.timelineEndNoticed) {
          s.historical.timelineEndNoticed = true;
          own("end of the timeline", () => native().pushInbox(s, { type: "board", title: ctx.t({ de: "Das Ende der Aufzeichnung", en: "The end of the records" }), body: ctx.t(END) }));
        }
        return ctx.t(END);
      }
      const season = s.season;
      regions.together(s, () => history.archiveQualification(s));
      const away = s.regionEvents;
      const out = next(...args);
      if (s.season !== season)
        own("tidy the save", () => {
          // (the game keeps only the regional events between your first and last one)
          const h = (s.seasonHistory || []).find((x) => x.season === season);
          if (h) {
            h.regionEvents = away;
            h.label = (data.history().eras[season - 1] || {}).label;
          }
          slim.slimSeason(s);
        });
      if (s.season !== season) ctx.events.emit("historical:season", { state: s, from: season });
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
        const sets = (e.stages || []).some((r) => r.bestOfSets === 3);
        for (const slot of e.slots || []) if (sets || slot.winner != null || slot.seriesIds) keep.push([slot, slot.bestOf, slot.fixtureId]);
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

    // squads and the transfer windows of the time
    wrap("league:absenceOf", (next, args) => {
      const a = args[1] && args[1].historicalRosterAbsence;
      return a && a.until >= args[0].currentDate ? a : next(...args);
    });
    wrap("league:isAvailable", (next, args) => {
      const a = args[1] && args[1].historicalRosterAbsence;
      return a && a.until >= args[0].currentDate ? false : next(...args);
    });
    wrap("league:autoLineup", (next, args) => {
      const [s, team] = args;
      if (!team || !team.lineup || !team.lineup.length) return next(...args);
      return own("autoLineup", () => history.historicalLineup(team, league("availableIds")(s, team)), () => next(...args));
    });
    hook("league:transferWindow", (state, [, date]) => history.transferWindow(state, date || state.currentDate), { open: false, kind: "closed", nextOpens: null });
    hook("league:transferWindows", (state) => history.transferWindows(state), () => []);
    hook("league:windowKey", (state, [, date]) => history.transferWindowKey(state, date || state.currentDate), null);
    hook("league:signedThisWindow", (state, [, p]) => {
      if (!p || !p.signedDate) return false;
      const key = history.transferWindowKey(state, state.currentDate);
      return key !== null && key === history.transferWindowKey(state, p.signedDate);
    }, false);
    wrap("league:completeTransfer", (next, args) => {
      const [s, p, from, to, , , , rand] = args;
      const region = s.userRegion;
      own("recordTransfer", () => history.recordTransfer(s, p, from, to));
      const need = from && from.id !== s.userTeamId && from.id >= 0 ? from : null;
      const second = need && need.playerIds.length <= 3 && need.playerIds.includes(p.id) ? own("replacementForSale", () => history.replacementForSale(s, need, p, league("residencyBlock"), league("homeOf")), null) : null;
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
        need.lineup = history.historicalLineup({ lineup }, need.playerIds);
      }
      return out;
    });
    wrap("league:rosterMin", (next, args) => (selling ? 2 : next(...args)));
    const sale = (sellerOf) => (next, args) => {
      const s = args[0];
      const target = sellerOf(s, args);
      const seller = target && (s.teams || []).find((t) => t.id === target.teamId);
      const may = seller && seller.id !== s.userTeamId && own("replacementForSale", () => !!history.replacementForSale(s, seller, target, league("residencyBlock"), league("homeOf")), false);
      if (may) selling++;
      try {
        return next(...args);
      } finally {
        if (may) selling--;
      }
    };
    const find = (s, id) => (s.players || []).find((p) => p.id === id);
    // (a place in a qualifier whose player nobody recorded: there is nobody to sign)
    const nobody = { ok: false, error: ctx.t({ de: "Von diesem Platz ist kein Spieler überliefert.", en: "Nobody is on record for this place." }) };
    wrap("league:makeOffer", (next, args) => (find(args[0], args[1])?.archivalSlot ? nobody : sale((s, a) => find(s, a[1]))(next, args)));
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

  // the titles of these seasons carry their own words ("RLRS Season 5 Europe Champion"); some are real ones in the game
  if (ctx.hooks.has("titles:describe"))
    ctx.hooks.around(
      "titles:describe",
      (next, t, ...rest) => {
        if (!t || !t.label || !/^historical:/.test(String(t.id))) return next(t, ...rest);
        const real = t.gameId && next({ id: t.gameId, k: t.k, y: t.y }, ...rest);
        const known = real && real.display && real.display !== t.gameId;
        const kind = known ? null : next({ k: t.k, y: t.y }, ...rest);
        return { key: `id:${t.id}`, id: known ? t.gameId : kind ? kind.id : t.id, text: t.label, display: t.label, kind: t.k, year: t.y };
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
          regions.together(state, () => {
            history.prepareLoad(state, undefined, native());
            history.restoreUndrawnQualifiers(state, native());
          });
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
