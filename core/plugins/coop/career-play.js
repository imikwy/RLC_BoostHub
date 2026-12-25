// @ts-check
"use strict";

/**
 * Co-op, step 2b: the career's matches together.
 *
 * When the host plays a career match of their club and friends of their party are players of that club, the match is
 * played in Rocket League together, exactly like a ranked match together (match.js: the host's game is the LAN server,
 * the friends join through the hub's tunnel, the host's PC runs the bots), and it counts through the game's own result
 * path, as if the game had tracked it:
 *
 *   line-up   league:sideLineup (around): the party's friends always play for the club (the host first, then the
 *             friends, then the club's best of the rest), as in a co-op career of any sports game; league:lineupFor:
 *             a friend whose player is at the opposing club (the host moved them there: friendClub) plays for it,
 *             against the host, on orange
 *   start     main:playMatchRlbot (around): the friends are asked to open Rocket League (match:prepare; a career party
 *             does not open it on joining), the host's screen says whom it waits for; once all are ready (or after
 *             PREPARE_MS without the missing ones: their players are bots then) the cars are built as the game builds
 *             them (botCarFor: the club's other players and the opponents, each at their strength, in their car) and
 *             the co-op start runs (the career game's arena, its length)
 *   series    main:startNextSeriesGame (around): the next game of a series goes the same way (the game's own would
 *             start it in an RLBot session of its own, without the friends). A friend gone between two games: the next
 *             one is started afresh as the game's own match (alone()), and a finished lobby never stays open long
 *             enough for Rocket League to load a match of its own in it (leaveLobbyLater)
 *   result    our plugin's scoreboard (coop:result) becomes a result file in the game's format, handed to the game's
 *             result read once (main:readMatchResult, as sim-rest does) and applied with tryApplyResultFile: stats,
 *             series, standings, the next game, all the game's own. Every friend gets their line, the series and their
 *             new path (career:you).
 *   road      a Road to Pro series (a cup, 6Mans, a trial: road-to-pro's own fixtures) goes the same way. Its line-ups
 *             stand in the fixture (the friend is in them when road-to-pro put them there), nobody is swapped in
 *   failure   the start given up or the match gone without a result: the game's own "interrupted" path
 *             (pauseUnfinishedMatch: nothing recorded, play the match again)
 *
 * The pure parts (lineupWith, resultFile, secondsOf, labelOf) are exported for the tests.
 */

/** how long the host waits for the friends' Rocket League before the match goes on without the missing ones */
const PREPARE_MS = 3 * 60 * 1000;
/** a direct connection to a friend gets this long; the match itself cannot go over the relays */
const LINK_MS = 15 * 1000;
const POLL_MS = 1000;
/** a friend who is not ready is asked again this often (their hub was not there yet, or their game only came now) */
const ASK_AGAIN_MS = 20 * 1000;
/** between two games of a series: the finished lobby is left after this. Rocket League's own next match came 68 to 71 s
 *  after the end in our tests, on whatever arena it likes: it would pass for the series' next game */
const LOBBY_MS = 45 * 1000;

/**
 * The club's line-up with the party's friends in it: the user first (when in it), then the friends, then the others, the
 * strongest first (without `ratingOf`: in their order); as long as it was (the team size). Friends who are not in the club's list are never added (only the
 * players the game put up for this side can be swapped).
 * @param {number[]} lineup @param {number[]} friends @param {number|null} userId @param {number[]} [squad] the club's players
 * @param {(id: number) => number} [ratingOf]
 */
function lineupWith(lineup, friends, userId, squad, ratingOf) {
  const size = lineup.length;
  if (!size) return lineup.slice();
  const pool = new Set([...(squad || []), ...lineup].map(Number));
  const want = friends.map(Number).filter((id) => pool.has(id) && id !== userId);
  const out = [];
  if (userId != null && lineup.includes(userId)) out.push(userId);
  for (const id of want) if (out.length < size && !out.includes(id)) out.push(id);
  // a friend takes a place: the weaker of the others leaves it, whatever the order of the list
  const rest = lineup.filter((id) => !out.includes(id));
  if (ratingOf) rest.sort((a, b) => (Number(ratingOf(b)) || 0) - (Number(ratingOf(a)) || 0));
  for (const id of rest) if (out.length < size && !out.includes(id)) out.push(id);
  return out;
}

/** the career game's length in seconds ("FiveMinutes" and the like; numbers as they come) */
function secondsOf(matchLength) {
  const words = { One: 1, Two: 2, Three: 3, Four: 4, Five: 5, Six: 6, Seven: 7, Eight: 8, Nine: 9, Ten: 10, Twenty: 20 };
  if (typeof matchLength === "number" && matchLength > 0) return Math.round(matchLength);
  const m = String(matchLength || "").match(/^(One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Twenty|\d+)\s*Minutes?$/i);
  if (!m) return 300;
  const key = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  const n = words[key] || Number(m[1]);
  return n > 0 ? n * 60 : 300;
}

/**
 * The co-op scoreboard (match.js readResult) as the game's result file (the shape of the career plugin's
 * last_result.json, as sim-rest writes it). The host's side is blue; every line carries the name the career knows the
 * player by, so the game places it on its player (matchScoreboard): the host, each friend, each bot.
 * @param {{ matchId: any, seqFloor: number, now: number, ev: any, me: { name: string }, friends: { id: string, name: string, team?: number }[] }} o
 */
function resultFile(o) {
  const ev = o.ev || {};
  const score = Array.isArray(ev.score) ? ev.score : [0, 0];
  const line = (x, name, team, me, bot) => ({
    name: String(name || (x && x.name) || ""),
    team,
    me: !!me,
    bot: !!bot,
    goals: Number(x && x.goals) || 0,
    assists: Number(x && x.assists) || 0,
    saves: Number(x && x.saves) || 0,
    shots: Number(x && x.shots) || 0,
    score: Number(x && x.score) || 0,
    ...(x && x.demos != null ? { demos: Number(x.demos) || 0 } : {}),
  });
  const players = [];
  players.push(line(ev.me, o.me.name, 0, true, false));
  for (const f of o.friends) players.push(line((ev.friends || {})[f.id], f.name, f.team === 1 ? 1 : 0, false, false));
  for (const b of Array.isArray(ev.bots) ? ev.bots : []) players.push(line(b, b && b.name, b && b.team === 1 ? 1 : 0, false, true));
  const me = players[0];
  return {
    seq: Math.max(Math.floor(o.now / 1000), Math.floor(o.seqFloor || 0) + 1),
    matchId: String(o.matchId),
    teamGoals: Number(score[0]) || 0,
    oppGoals: Number(score[1]) || 0,
    overtime: !!ev.ot,
    players,
    userGoals: me.goals,
    userAssists: me.assists,
    userSaves: me.saves,
    userShots: me.shots,
    coop: true,
  };
}

/** a series of Road to Pro (road-to-pro/main.js launchCustomFixture): its line-ups are in the fixture, the user is home */
const isRoad = (fx) => !!(fx && (fx.rlcRoadCup || fx.rlcSixMans || fx.rlcTrial));
/** what a Road to Pro series is called and who stands on the other side */
function roadNames(fx) {
  if (fx.rlcRoadCup) return { event: [fx.rlcRoadCup.eventTitle, fx.rlcRoadCup.stage].filter(Boolean).join(" · "), opp: fx.rlcRoadCup.oppTeam || "" };
  if (fx.rlcSixMans) return { event: `RL6Mans · Rank ${fx.rlcSixMans.rank || "C"}`, opp: "" };
  return { event: `Trial · ${(fx.rlcTrial && fx.rlcTrial.club) || ""}`, opp: "" };
}

/** "RLCS Open 2 · Karmine Corp · game 2" */
function labelOf(eventName, oppName, gameNo, bestOf, de) {
  const parts = [eventName, oppName ? (de ? `gegen ${oppName}` : `against ${oppName}`) : ""].filter(Boolean);
  if (bestOf > 1) parts.push(de ? `Spiel ${gameNo}` : `game ${gameNo}`);
  return parts.join(" · ").slice(0, 80);
}

/**
 * The hooks and the run. api: what main.js lends.
 * @param {{ ctx: any, log: any, safe: Function, state: () => any, isCareer: (s: any) => boolean, userOf: (s: any) => any,
 *   playerOf: (s: any, id: any) => any, partyFriends: () => { id: string, entry: any, pid: number|null, name: string, online: boolean, game: string }[],
 *   tell: (id: string, type: string, body: any) => void, startMatch: (m: any) => Promise<any>, cancelMatch: (id: string) => boolean,
 *   sendYou: (entry: any, force?: boolean) => void, eventName: (s: any, fx: any) => string, setPhase: (ph: string) => void,
 *   gameStatus?: () => any, elsewhere?: (names: string[]) => void,
 *   prepareMs?: number, pollMs?: number, watchMs?: number, lobbyMs?: number }} api
 */
function makeCareerPlay(api) {
  const { ctx, log, safe, state, isCareer, userOf, playerOf } = api;
  // the waits (the tests make them short)
  const prepareMs = api.prepareMs || PREPARE_MS;
  const pollMs = api.pollMs || POLL_MS;
  const watchMs = api.watchMs || 2000;
  const lobbyMs = api.lobbyMs || LOBBY_MS;
  const main = (n) => safe("game " + n, () => ctx.game.get("main", n), null);
  const engine = () => main("engine");
  const on = () => safe("setting", () => ctx.settings.get("careerTogether") !== false, true);
  const de = () => {
    const i18n = main("I18N");
    return String((i18n && typeof i18n.getLanguage === "function" && safe("lang", () => i18n.getLanguage(), "en")) || "en").startsWith("de");
  };
  /** a text for the hub window (its status line, the game's "interrupted"): the game's language through ctx.t, {name}
   *  from vars. The match label stays German or English (labelOf): it goes to our BakkesMod plugin's menus too */
  const L = (d, e, vars) => {
    if (typeof ctx.t === "function") return ctx.t({ de: d, en: e }, vars);
    const s = de() ? d : e;
    return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)) : s;
  };
  const status = (phase, msg, step) => {
    const send = main("sendStatus");
    if (typeof send === "function") safe("status", () => send(phase, msg, step || null));
  };

  /** the series being played together: { fixtureId } (the next game of it comes through startNextSeriesGame) */
  let series = null;
  /** the game running now: { fx, id, gameNo, friends, done: Promise } */
  let current = null;
  /** the result file the game reads once (readMatchResult) */
  let handOver = null;
  /** a fixture whose start goes to the game's own once (nobody of the party was ready) */
  let ownStart = null;
  /** who is waited for before a start: { fixtureId, names, go } (go: the host plays without them) */
  let waitsFor = null;
  /** the finished lobby of a series that goes on (leaveLobbyLater) */
  let lobbyTimer = null;
  /** the last fixture the host was told about friends at other clubs */
  let toldElsewhere = null;

  /** the party's friends whose players are at a club: the user's (default) or another one. A friend whose hub is too
   *  old for career matches together (no "career-match" in what it publishes) is left out: their player plays as the
   *  game's bot, as before (an older hub would count the match as ranked, and never open its game for it) */
  const warnedOld = new Set();
  function clubFriends(s, teamId) {
    const u = userOf(s);
    const club = teamId != null ? teamId : u && u.teamId;
    if (club == null) return [];
    return api.partyFriends().filter((f) => {
      if (f.canCareer === false) {
        if (!warnedOld.has(f.id)) {
          warnedOld.add(f.id);
          log.warn(`co-op career: ${f.name}'s hub is older (no career matches together yet): their player plays as a bot until they update`);
        }
        return false;
      }
      const p = f.pid != null ? playerOf(s, f.pid) : null;
      return p && !p.retired && Number(p.teamId) === Number(club);
    });
  }
  /** the club the user's club plays in this fixture */
  function oppOf(s, fx) {
    if (isRoad(fx)) return fx.awayId;
    const e = engine();
    const side = e && typeof e.userSideId === "function" ? safe("userSideId", () => e.userSideId(s, fx), null) : null;
    return side == null ? null : fx.homeId === side ? fx.awayId : fx.homeId;
  }
  /** is this a career match of the user's club the friends can play: not watched, not ranked or a scrim (ranked plays
   *  those its own way, its party is its own), not Kick Off, the user's side known */
  function ours(s, fx) {
    if (!isCareer(s) || !fx || fx.spectating || fx.rlcRanked) return false;
    if (isRoad(fx)) return !!fx.lineups;
    if (fx.kickoff) return false;
    const e = engine();
    const side = e && typeof e.userSideId === "function" ? safe("userSideId", () => e.userSideId(s, fx), null) : null;
    return side != null;
  }

  /** how strong a player of the career is now (the game's own measure: rating and form) */
  const ratingIn = (s) => (id) => {
    const p = playerOf(s, id);
    const e = engine();
    return !p ? 0 : e && typeof e.effRating === "function" ? e.effRating(p) : Number(p.rating) || 0;
  };

  /** a match with drafted rosters (the Captains Draft, All-Stars ...): its line-ups are the draft's, nobody else's */
  const drafted = (fx) => !!(fx && fx.rlcEvent && fx.rlcEvent.mixed);

  // ---- the line-up: the friends play
  if (ctx.hooks.has("league:sideLineup")) {
    ctx.hooks.around("league:sideLineup", (next, s, fx, ...rest) => {
      const list = next(s, fx, ...rest);
      if (!on() || !Array.isArray(list) || !list.length || drafted(fx)) return list;
      return safe(
        "co-op line-up",
        () => {
          if (!ours(s, fx) || isRoad(fx)) return list;
          const friends = clubFriends(s).map((f) => f.pid);
          if (!friends.length) return list;
          const u = userOf(s);
          const squad = s.players.filter((p) => p && u && Number(p.teamId) === Number(u.teamId)).map((p) => p.id);
          return lineupWith(list, friends, s.userPlayerId, squad, ratingIn(s));
        },
        list
      );
    }, { priority: 1000 }); // outermost: after ranked's and the events' own line-ups (their sizes) are made
  } else log.warn("co-op career: league:sideLineup not found: the friends are not put in the line-up");

  // the opposing club's line-up: a friend of the party who plays there is in it (against the host)
  if (ctx.hooks.has("league:lineupFor")) {
    ctx.hooks.around("league:lineupFor", (next, s, team, fx, ...rest) => {
      const list = next(s, team, fx, ...rest);
      if (!on() || !Array.isArray(list) || !list.length || !team || !fx || drafted(fx)) return list;
      return safe(
        "co-op opposing line-up",
        () => {
          if (!ours(s, fx) || isRoad(fx) || Number(team.id) !== Number(oppOf(s, fx))) return list;
          const friends = clubFriends(s, team.id).map((f) => f.pid);
          if (!friends.length) return list;
          const squad = s.players.filter((p) => p && Number(p.teamId) === Number(team.id)).map((p) => p.id);
          return lineupWith(list, friends, null, squad, ratingIn(s));
        },
        list
      );
    }, { priority: 1000 });
  }

  // ---- the result read: our file once
  if (ctx.hooks.has("main:readMatchResult")) {
    ctx.hooks.around("main:readMatchResult", (next, ...args) => (handOver ? handOver : next(...args)));
  }

  /** the friends of this match: the party's, in a line-up the game plays; team 0 with the host, 1 against */
  function friendsFor(s, fx) {
    const e = engine();
    if (!e) return [];
    if (isRoad(fx)) {
      const lineup = ((fx.lineups || {})[fx.homeId] || []).map(Number);
      return clubFriends(s).filter((f) => lineup.includes(Number(f.pid))).map((f) => ({ ...f, team: 0 }));
    }
    const lineup = typeof e.sideLineup === "function" ? safe("sideLineup", () => e.sideLineup(s, fx), []) || [] : [];
    const mine = clubFriends(s).filter((f) => lineup.includes(f.pid)).map((f) => ({ ...f, team: 0 }));
    const opp = oppOf(s, fx);
    const oppTeam = opp != null && typeof e.teamById === "function" ? e.teamById(s, opp) : null;
    const theirs = oppTeam && typeof e.lineupFor === "function" ? safe("lineupFor", () => e.lineupFor(s, oppTeam, fx), []) || [] : [];
    const against = opp != null ? clubFriends(s, opp).filter((f) => theirs.includes(f.pid)).map((f) => ({ ...f, team: 1 })) : [];
    return [...mine, ...against];
  }

  /** the party's friends whose players are at a third club: this match goes without them. The host hears it once a
   *  match (it went on without a word, and nobody knew why: ale's report) */
  function tellElsewhere(s, fx) {
    if (typeof api.elsewhere !== "function" || toldElsewhere === String(fx.id)) return;
    const u = userOf(s);
    const clubs = [u && u.teamId, oppOf(s, fx)].filter((x) => x != null).map(Number);
    const names = api
      .partyFriends()
      .filter((f) => f.canCareer !== false && f.online)
      .filter((f) => {
        const p = f.pid != null ? playerOf(s, f.pid) : null;
        return p && !p.retired && !clubs.includes(Number(p.teamId));
      })
      .map((f) => f.name);
    if (!names.length) return;
    toldElsewhere = String(fx.id);
    log.info(`co-op career: ${names.join(", ")} not at the host's club or the opponent's: this match goes without them`);
    api.elsewhere(names);
  }

  /**
   * A game of the career without the friends after all: the game's own match, started afresh. Never the game's own
   * "next game of the series" after a game together: that one goes on in the RLBot match the series began with, and
   * there is none. It took up the spec of an older match, or started nothing and counted whatever Rocket League's
   * lobby loaded next (ale: game 5 on a Rocket Labs arena).
   */
  function alone(fx, msg) {
    current = null;
    series = null;
    clearTimeout(lobbyTimer);
    ownStart = fx.id;
    const play = main("playMatchRlbot");
    if (typeof play !== "function") {
      ownStart = null;
      return interrupted(msg);
    }
    status("launching", msg, "bots");
    // what the game writes for each next game of a series (its scoreboard, names, kickoffs): the start alone does not
    if ((fx.games || []).length)
      for (const n of ["exportScoreBug", "exportTimeout", "exportTitles", "exportLocker", "exportKickoffCalls"]) {
        const f = main(n);
        if (typeof f === "function") safe(n, () => f(fx));
      }
    return play(fx.id, fx);
  }

  /** the series goes on: our game does not wait for the next start in the finished lobby (see LOBBY_MS). Usually it is
   *  in free play or the next lobby long before; this is for "stay on the end screen" and a long wait for a friend */
  function leaveLobbyLater(fx) {
    clearTimeout(lobbyTimer);
    lobbyTimer = setTimeout(
      () =>
        safe("finished lobby", () => {
          const st = typeof api.gameStatus === "function" ? api.gameStatus() : null;
          if (!live(fx) || !st || !st.alive || st.where !== "offline-match" || st.over !== true) return;
          const rcon = main("rconSend");
          if (typeof rcon !== "function") return;
          log.info("co-op career: the next game takes a while: out of the finished lobby, into the menu");
          Promise.resolve(rcon(["rcon_refresh_allowed", 'unreal_command "disconnect"'], 3000)).catch((e) => log.warn("co-op career: the finished lobby could not be left: " + (e && e.message)));
        }),
      lobbyMs
    );
    lobbyTimer.unref && lobbyTimer.unref();
  }

  // ---- the start: instead of the game's own RLBot match when friends play
  if (ctx.hooks.has("main:playMatchRlbot")) {
    ctx.hooks.around("main:playMatchRlbot", (next, fixtureId, fx, ...rest) => {
      if (ownStart != null && String(ownStart) === String(fixtureId)) {
        ownStart = null;
        return next(fixtureId, fx, ...rest);
      }
      if (!on()) return next(fixtureId, fx, ...rest);
      const s = state();
      const fixture = fx || safe("fixture", () => engine().fixtureById(s, fixtureId), null);
      if (ours(s, fixture)) safe("friends elsewhere", () => tellElsewhere(s, fixture));
      if (!ours(s, fixture) || !friendsFor(s, fixture).length) {
        series = null;
        return next(fixtureId, fx, ...rest);
      }
      series = { fixtureId: fixture.id };
      return playTogether(fixture);
    }, { priority: 1000 }); // outermost: a game together never goes through the hooks of the game's own start

  } else log.warn("co-op career: main:playMatchRlbot not found: career matches are not played together");

  if (ctx.hooks.has("main:startNextSeriesGame")) {
    ctx.hooks.around("main:startNextSeriesGame", (next, fx, ...rest) => {
      if (!series || !fx || fx.id !== series.fixtureId) return next(fx, ...rest);
      if (!live(fx)) return undefined; // called off meanwhile: nothing to start any more
      const s = state();
      if (!on() || !friendsFor(s, fx).length) {
        // the friends are gone (left the party, their hub restarted): the rest of the series is the game's own again
        log.warn(`co-op career: no friend left for game ${(fx.games || []).length + 1} of the series: it goes on as the game's own match`);
        return alone(fx, L("Co-op: deine Freunde sind nicht mehr da, das nächste Spiel startet normal.", "Co-op: your friends are gone, the next game starts as usual."));
      }
      return playTogether(fx);
    }, { priority: 1000 });
  } else log.warn("co-op career: main:startNextSeriesGame not found: a series' next game goes without the friends");

  log.info(`co-op career: ready (line-up ${ctx.hooks.has("league:sideLineup") ? "yes" : "no"}, start ${ctx.hooks.has("main:playMatchRlbot") ? "yes" : "no"}, series ${ctx.hooks.has("main:startNextSeriesGame") ? "yes" : "no"}, result ${ctx.hooks.has("main:readMatchResult") ? "yes" : "no"})`);

  const live = (fx) => {
    const s = state();
    return !!s && s.pendingMatch != null && String(s.pendingMatch) === String(fx.id);
  };

  /** why a friend is not ready, for the host's screen */
  function whyNot(f) {
    const n = { name: f.name };
    if (!f.online) return L("{name} ist gerade nicht verbunden.", "{name} is not connected right now.", n);
    if (f.game === "busy") return L("{name} ist noch in einem Spiel oder Training.", "{name} is still in a match or in training.", n);
    if (f.game === "normal" || (f.game === "failed" && f.gameWhy === "normal")) return L("{name} hat Rocket League ohne BoostHub offen: schliessen und über den Hub öffnen.", "{name} has Rocket League open without BoostHub: close it and open it from the hub.", n);
    if (f.game === "failed" && f.gameWhy === "anticheat") return L("Bei {name} läuft Easy Anti-Cheat noch: Rocket League ganz schliessen.", "Easy Anti-Cheat still runs on {name}'s PC: close Rocket League fully.", n);
    if (f.game === "failed" && f.gameWhy === "plugin") return L("Bei {name} antwortet BakkesMod nicht.", "BakkesMod does not answer on {name}'s PC.", n);
    if (f.game === "failed") return L("Bei {name} ging Rocket League nicht auf.", "Rocket League did not open on {name}'s PC.", n);
    if (f.game === "ready") return L("Die Verbindung zu {name} wird aufgebaut …", "Connecting to {name} …", n);
    return L("Rocket League von {name} öffnet sich …", "{name}'s Rocket League is opening …", n);
  }
  // how far a start is: before, the screen said "running" from the click on, whatever happened behind it
  ctx.events.on("coop:stage", (ev) =>
    safe("stage", () => {
      if (!current || !ev || ev.match !== current.id || !live(current.fx)) return;
      const names = current.friends.map((f) => f.name).join(", ");
      const msg = {
        lobby: () => L("Co-op: die Lobby geht auf …", "Co-op: the lobby opens …"),
        joining: () => L("Co-op: {names} tritt bei …", "Co-op: {names} is joining …", { names }),
        bots: () => L("Co-op: die Bots kommen …", "Co-op: the bots are coming …"),
      }[ev.stage];
      if (msg) status("launching", msg(), "bots");
    })
  );

  /** wait for the friends' Rocket League (ready in the menu); the ones still missing at the end play as bots */
  async function prepare(fx, label) {
    const ids = new Set(friendsFor(state(), fx).map((f) => f.id));
    for (const id of ids) api.tell(id, "match:prepare", { label });
    const end = Date.now() + prepareMs;
    const linkEnd = Date.now() + (api.linkMs == null ? LINK_MS : api.linkMs);
    let ready = [];
    let asked = Date.now();
    const wait = (waitsFor = { fixtureId: fx.id, names: [], go: false });
    const over = () => {
      if (waitsFor === wait) waitsFor = null;
    };
    for (;;) {
      if (!live(fx)) {
        over();
        // called off while we waited: the friends' screens hear it (their game stays open, nothing counts)
        for (const id of ids) api.tell(id, "match:over", { match: `c${fx.id}`, why: "cancelled" });
        return null;
      }
      const now = friendsFor(state(), fx).filter((f) => ids.has(f.id));
      ready = now.filter((f) => f.online && f.game === "ready" && f.direct !== false);
      // here, but the two PCs do not reach each other: one of them must not keep everybody from playing
      const far = Date.now() > linkEnd ? now.filter((f) => f.online && f.direct === false) : [];
      const missing = now.filter((f) => !ready.includes(f) && !far.includes(f));
      if (!missing.length) {
        for (const f of far) {
          api.tell(f.id, "match:over", { match: `c${fx.id}`, why: "no link" });
          log.warn(`co-op career: no direct connection to ${f.name}: their player plays as a bot`);
        }
        if (far.length && typeof api.far === "function") api.far(far.map((f) => f.name));
        over();
        return ready;
      }
      if (Date.now() > end || wait.go) {
        for (const f of missing) {
          api.tell(f.id, "match:over", { match: `c${fx.id}`, why: "not ready" });
          log.warn(`co-op career: ${f.name}'s Rocket League was not ready (${f.online ? f.game : "offline"}${f.gameWhy ? ", " + f.gameWhy : ""}): their player plays as a bot${wait.go ? ", the host goes on without them" : ""}`);
        }
        over();
        return ready;
      }
      if (Date.now() - asked >= (api.askMs || ASK_AGAIN_MS)) {
        asked = Date.now();
        for (const f of missing) if (f.online && f.game !== "ready") api.tell(f.id, "match:prepare", { label, again: true });
      }
      wait.names = missing.map((f) => f.name);
      const names = wait.names.join(", ");
      const say = L("Co-op: wartet auf {names}.", "Co-op: waiting for {names}.", { names }) + " " + missing.map(whyNot).join(" ");
      if (say !== wait.said) log.info(`co-op career: ${(wait.said = say)}`);
      status("launching", say, "bots");
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  /**
   * One game of the series together. Resolves once the game is on (or the start is over), as the game's own
   * playMatchRlbot does once its match is loaded; the wait for the result and the count go on behind it.
   */
  async function playTogether(fx) {
    if (current) {
      const old = current;
      if (live(old.fx) && String(old.fx.id) === String(fx.id)) {
        log.warn("co-op career: a game together runs already");
        return;
      }
      // the last one was called off a moment ago and is still on its way out: its end first, then this one
      if (old.id) api.cancelMatch(old.id);
      for (const end = Date.now() + 5000 + 2 * watchMs; current === old && Date.now() < end; ) await new Promise((r) => setTimeout(r, 50));
      if (!live(fx)) return ended(fx, "cancelled");
      if (current) return interrupted(L("Das letzte Co-op-Spiel wird noch beendet. Versuch es gleich nochmals.", "The last co-op game is still being closed. Try again in a moment."), fx);
    }
    const s = state();
    const e = engine();
    const gameNo = (fx.games || []).length + 1;
    const bestOf = Number(fx.bestOf) || 1;
    const sideId = isRoad(fx) ? fx.homeId : e.userSideId(s, fx);
    const oppTeam = e.teamById(s, fx.homeId === sideId ? fx.awayId : fx.homeId);
    const road = isRoad(fx) ? roadNames(fx) : null;
    const label = road ? labelOf(road.event, road.opp, gameNo, bestOf, de()) : labelOf(safe("event name", () => api.eventName(s, fx), ""), oppTeam && oppTeam.name, gameNo, bestOf, de());
    const run = { fx, gameNo, id: "", friends: [], cancelled: false, ended: null };
    current = run;
    try {
      status("launching", L("Co-op: deine Freunde öffnen Rocket League …", "Co-op: your friends are opening Rocket League …"), "bots");
      const ready = await prepare(fx, label);
      if (!ready || !live(fx)) return ended(fx, "cancelled");
      run.friends = ready;
      const cars = carsFor(state(), fx, new Set(ready.map((f) => f.pid)));
      run.id = `c${fx.id}g${gameNo}${Math.floor(Math.random() * 1e4)}`.slice(0, 24);
      const arena = safe("arena", () => main("arenaFor")(fx, gameNo - 1), null);
      const pids = cars.map((c) => Number(c.pid)).filter((x) => Number.isInteger(x) && x > 0);
      log.info(`co-op career: ${label}: with ${ready.map((f) => f.name).join(", ") || "nobody (they were not ready)"}, ${cars.length} bot(s)${arena && arena.upk ? `, ${arena.upk}` : ""}`);
      if (!ready.length) {
        // nobody made it: the game's own start after all (a match without friends is the game's)
        return alone(fx, L("Co-op: niemand bereit, das Spiel startet normal.", "Co-op: nobody ready, the game starts it as usual."));
      }
      // the scoreboard of this game (its number in the series, the series score): the game's own start sends it
      // through exportLocker, which a game together never passes; without it every game read "game 1" (a report)
      safe("scoreboard", () => {
        const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
        if (bm && typeof bm.sendBoard === "function") bm.sendBoard(fx.id);
      });
      // the same for its length: "from the next game on" also in the middle of a series. A match under 5 minutes is
      // no setting of the game: our own kickoff has to start with that clock, or it puts it back to 5:00
      let short = 0;
      safe("match length", () => {
        const cs = ctx.services.has("career-settings") ? ctx.services.get("career-settings") : null;
        if (cs && typeof cs.beforeGame === "function") short = Number(cs.beforeGame(fx.id)) || 0;
      });
      const done = waitFor(run);
      clearTimeout(lobbyTimer);
      api.setPhase("starting");
      const size = road ? Number(fx.teamSize) || ((fx.lineups || {})[fx.homeId] || []).length : (safe("sideLineup", () => engine().sideLineup(state(), fx), []) || []).length;
      const r = await api.startMatch({
        id: run.id,
        mode: Math.max(2, Math.min(3, size || ready.length + 1)),
        friends: ready.map((f) => ({ id: f.id, name: f.name, team: f.team === 1 ? 1 : 0 })),
        cars,
        seconds: short || secondsOf(fx.matchLength),
        pids,
        kind: "career",
        label,
        map: arena && arena.upk,
        fixture: fx,
      });
      if (!r || !r.ok) {
        run.cancelled = true;
        if (!live(fx)) return ended(fx, "cancelled"); // the user called it off
        const why = (r && r.why) || "error";
        log.warn(`co-op career: the start of ${label} was given up: ${why}`);
        const said = failedWhy(why);
        interrupted(said ? said : L("Der Co-op-Start ging nicht ({why}).", "The co-op start did not work ({why}).", { why }));
        return;
      }
      status("inmatch", L("Co-op-Spiel läuft: {label}", "Co-op game on: {label}", { label }), "live");
      api.setPhase("playing");
      run.ended = done.then((end) => {
        if (current === run) current = null; // the result may start the series' next game at once
        if (end.kind === "result") safe("count", () => count(run, end.ev, label, bestOf));
        else if (end.kind === "cancelled") ended(fx, "cancelled");
        else if (live(fx)) interrupted(L("Das Co-op-Spiel endete ohne Ergebnis ({why}).", "The co-op game ended without a result ({why}).", { why: end.why || "?" }));
      });
      run.ended.catch((err) => log.error("co-op career game failed:", err));
      return;
    } catch (err) {
      log.error("co-op career game failed:", err);
      if (live(fx)) interrupted(L("Das Co-op-Spiel ging schief.", "The co-op game went wrong."));
    } finally {
      waitsFor = null;
      // not on (given up, called off, nobody ready): free for the next start; on: the count frees it
      if (current === run && !run.ended) current = null;
    }
  }

  /** why the start was given up, in words the host can do something with; "": the code itself is shown */
  function failedWhy(why) {
    const w = String(why || "");
    if (w === "normal") return L("Dein Rocket League läuft ohne BoostHub. Schliess es, der Hub öffnet es beim nächsten Start richtig.", "Your Rocket League runs without BoostHub. Close it, the hub opens it the right way with the next start.");
    if (w === "anticheat") return L("Easy Anti-Cheat läuft noch. Schliess Rocket League ganz und starte nochmals.", "Easy Anti-Cheat is still running. Close Rocket League fully and start again.");
    if (w === "plugin") return L("BakkesMod antwortet nicht. Starte Rocket League und BakkesMod neu.", "BakkesMod does not answer. Restart Rocket League and BakkesMod.");
    if (w === "rlbot" || w === "bots") return L("Die Bots kamen nicht ins Spiel. Starte nochmals.", "The bots did not get into the game. Start again.");
    if (w === "lobby") return L("Die Lobby ging nicht auf. Starte nochmals.", "The lobby did not open. Start again.");
    if (w === "joining" || w.startsWith("friend:")) return L("Dein Freund kam nicht in die Lobby. Starte nochmals.", "Your friend did not get into the lobby. Start again.");
    if (w === "game: closed" || w === "open") return L("Rocket League ist zu. Starte nochmals.", "Rocket League is closed. Start again.");
    return "";
  }

  /** the cars of everyone but the humans, as the game builds them (botCarFor: their strength, their car) */
  function carsFor(s, fx, humans) {
    const e = engine();
    const carFor = main("botCarFor");
    if (!e || typeof carFor !== "function") throw new Error("the game's botCarFor is missing");
    const diff = Object.assign({}, e.difficultyOf(s), { botSystem: e.botSystemOf(s).id });
    // for the bots plugin: people play beside the AI here (its team-mates' strength in co-op)
    diff.rlcCoop = true;
    const sideId = isRoad(fx) ? fx.homeId : e.userSideId(s, fx);
    const home = fx.homeId === sideId;
    const myTeam = e.teamById(s, sideId);
    const oppTeam = e.teamById(s, home ? fx.awayId : fx.homeId);
    const shift = fx.botShift || {};
    const talk = (p) => (typeof e.talkBoostFor === "function" ? safe("talk boost", () => e.talkBoostFor(fx, p.id), 0) : 0);
    const cars = [];
    if (isRoad(fx)) {
      // people of the ladder are no players of the save: road-to-pro lends them a body (its league:playerById hook)
      const byId = (id) => safe("player", () => e.playerById(s, id), null) || safe("road player", () => ctx.game.get("league", "playerById")(s, id), null);
      const side = (id, team, club, isHome) =>
        ((fx.lineups || {})[id] || []).filter((x) => x !== s.userPlayerId && !humans.has(x)).forEach((x, k) => {
          const p = byId(x);
          if (!p) throw new Error(`player ${x} of the Road to Pro series is missing`);
          cars.push(carFor(p, team, Number(team ? shift.opp : shift.mine) || 0, club, isHome, diff, k, talk(p)));
        });
      side(fx.homeId, 0, myTeam, true);
      side(fx.awayId, 1, oppTeam, false);
      return named(cars);
    }
    const mates = e.sideLineup(s, fx).filter((id) => id !== s.userPlayerId && !humans.has(id)).map((id) => e.playerById(s, id)).filter(Boolean);
    mates.forEach((p, k) => cars.push(carFor(p, 0, Number(shift.mine) || 0, myTeam, home, diff, k, talk(p))));
    const opps = e.lineupFor(s, oppTeam, fx).filter((id) => !humans.has(id)).map((id) => e.playerById(s, id)).filter(Boolean);
    opps.forEach((p, k) => cars.push(carFor(p, 1, Number(shift.opp) || 0, oppTeam, !home, diff, k, talk(p))));
    return named(cars);
  }
  const named = (cars) => cars.filter(Boolean).map((c) => ({ ...c, name: String(c.name || "Bot").slice(0, 32) }));

  /** a Road to Pro series that did not come to its end: road-to-pro takes its fixture back at once (the score by games
   *  stays with the cup), so the next try is not blocked by it */
  function ended(fx, why, said) {
    if (isRoad(fx)) safe("road ended", () => ctx.events.emit("coop:road-ended", { fixtureId: fx.id, why, said: said || "" }));
  }

  /** the co-op run's end: its result, or its failure */
  function waitFor(run) {
    return new Promise((resolve) => {
      const off = [];
      const finish = (v) => {
        off.forEach((f) => safe("off", f));
        resolve(v);
      };
      const watch = setInterval(() => {
        // the user called the match off in the game (or the game paused it): the co-op match stops too
        if (!live(run.fx) && run.id) {
          api.cancelMatch(run.id);
          finish({ kind: "cancelled" });
        }
      }, watchMs);
      watch.unref && watch.unref();
      off.push(() => clearInterval(watch));
      const onResult = (ev) => ev && ev.match === run.id && finish({ kind: "result", ev });
      const onFailed = (ev) => ev && ev.match === run.id && finish({ kind: "failed", why: ev.why });
      off.push(ctx.events.on("coop:result", onResult));
      off.push(ctx.events.on("coop:failed", onFailed));
    });
  }

  /** the game's own "the game was interrupted" (nothing recorded; play the match again to go on) */
  function interrupted(msg, of) {
    const fx = of ? of : current ? current.fx : series ? { id: series.fixtureId, ...(safe("fixture", () => engine().fixtureById(state(), series.fixtureId), null) || {}) } : null;
    series = null;
    clearTimeout(lobbyTimer);
    api.setPhase("idle");
    const pause = main("pauseUnfinishedMatch");
    if (typeof pause === "function") safe("pause", () => pause(msg));
    else status("error", msg);
    if (fx) ended(fx, "interrupted", msg);
  }

  /** the result into the game's own path, then each friend's part */
  function count(run, ev, label, bestOf) {
    const s = state();
    const fx = run.fx;
    const u = userOf(s);
    const friends = run.friends.map((f) => ({ id: f.id, name: (playerOf(s, f.pid) || {}).name || f.name, pid: f.pid, entry: f.entry, team: f.team === 1 ? 1 : 0 }));
    const file = resultFile({ matchId: fx.id, seqFloor: Math.max(Number(s.matchResultAfter) || 0, Number(s.lastResultSeq) || 0), now: Date.now(), ev, me: { name: (u && u.name) || "" }, friends });
    const apply = main("tryApplyResultFile");
    let taken = false;
    handOver = file;
    try {
      taken = typeof apply === "function" && apply() === true;
    } catch (err) {
      log.error("co-op career: the game failed to take the result:", err);
      taken = false;
    } finally {
      handOver = null;
    }
    api.setPhase("result");
    if (!taken) {
      log.warn(`co-op career: the game did not take the result of ${label} (${file.teamGoals}-${file.oppGoals})`);
      interrupted(L("Das Spiel hat das Co-op-Ergebnis nicht angenommen.", "The game did not take the co-op result."));
      return;
    }
    log.info(`co-op career: ${label}: ${file.teamGoals}-${file.oppGoals}${file.overtime ? " OT" : ""} counted (${friends.map((f) => f.name).join(", ")} with the host)`);
    // how the series stands now (the fixture as the game left it)
    const now = safe("fixture", () => engine().fixtureById(state(), fx.id), null) || fx;
    const sideId = isRoad(now) ? now.homeId : safe("side", () => engine().userSideId(state(), now), null);
    const us = sideId === now.homeId ? Number(now.homeWins) || 0 : Number(now.awayWins) || 0;
    const them = sideId === now.homeId ? Number(now.awayWins) || 0 : Number(now.homeWins) || 0;
    const over = !!now.played;
    if (over) series = null;
    else leaveLobbyLater(fx);
    const lines = file.players.map((p) => ({ name: p.name, team: p.team, goals: p.goals, assists: p.assists, saves: p.saves, shots: p.shots, score: p.score }));
    // Road to Pro keeps what the two did together (duo.js): every game with its lines, the friends by their player
    if (isRoad(fx)) {
      const byName = new Map(friends.map((f) => [f.name, f.pid]));
      safe("road game", () =>
        ctx.events.emit("coop:road-game", {
          fixtureId: fx.id,
          // the series, whichever fixture it is played in (one that was cut off goes on in a new one)
          key: fx.rlcRoadCup ? `${fx.rlcRoadCup.eventId}|${fx.rlcRoadCup.stage || ""}` : fx.rlcSixMans ? String(fx.rlcSixMans.id) : String(fx.id),
          game: run.gameNo,
          over,
          ot: file.overtime,
          score: [file.teamGoals, file.oppGoals],
          lines: lines.map((l, i) => ({ ...l, me: i === 0, pid: i > 0 && i <= friends.length ? byName.get(l.name) ?? null : null })),
        })
      );
    }
    for (const f of friends) {
      // from the friend's side: a friend against the host sees their own club's score first
      const against = f.team === 1;
      api.tell(f.id, "match:result", {
        match: run.id,
        kind: "career",
        label,
        mode: Math.min(3, Math.max(2, file.players.filter((p) => p.team === 0).length)),
        won: against ? file.oppGoals > file.teamGoals : file.teamGoals > file.oppGoals,
        score: against ? [file.oppGoals, file.teamGoals] : [file.teamGoals, file.oppGoals],
        ot: file.overtime,
        lines: lines.map((l) => ({ ...l, team: against ? 1 - l.team : l.team, you: l.name === f.name })),
        series: against ? { game: run.gameNo, us: them, them: us, bestOf, over } : { game: run.gameNo, us, them, bestOf, over },
      });
      safe("path", () => api.sendYou(f.entry, true));
    }
  }

  return {
    /** who the start waits for (their names); null: it waits for nobody */
    waiting: () => (waitsFor && waitsFor.names.length ? { fixture: waitsFor.fixtureId, names: waitsFor.names.slice() } : null),
    /** the host does not wait any longer: the ones who are not ready play as bots */
    goOn: () => (waitsFor ? (waitsFor.go = true) : false),
    running: () => (current ? { id: current.id, fixture: current.fx.id } : null),
    _test: { get handOver() { return handOver; } } };
}

module.exports = { isRoad, roadNames, makeCareerPlay, lineupWith, resultFile, secondsOf, labelOf, PREPARE_MS };
