"use strict";

const E = require("./engine");

/**
 * Commentator (main part): two casters for the hub's matches and an RLCS-style interview after a career match.
 *
 * Where the hub learns about a match (all through the event bus, no other plugin changed for it but car-presets'
 * link, see README.md):
 *  - "game:match-starting" (the adapter): which fixture is played. The casters' context is built from it: the two
 *    sides' names, the event and its stage, the series, a rival (rivals service), the best-known opponent, the rank
 *    and a possible rank-up in ranked (ranked service, read only).
 *  - "bm:stream-score" (car-presets, from our BakkesMod plugin): the score of the hub's offline match on every
 *    change (start, goals, overtime, the end). Today our plugin sends it while a stream overlay is on.
 *  - "bm:match-event" (car-presets, from our BakkesMod plugin): every moment with its player (kickoff, goal, save,
 *    demo, the clock, overtime, the end). Not sent by the DLL yet: README.md says what it needs.
 *  - "bm:match-report" (car-presets): at full time, the goals with their game second and every player's numbers:
 *    the casters' recap of the match.
 *  - "game:match-finished" (the adapter): the series is in the save. A series the hub played itself gets a recap per
 *    game; then the interview.
 *
 * Where the lines show: in the hub's side panel (window part), and in Rocket League once our BakkesMod plugin knows
 * the "caster" command (status.json says caster: true; until then nothing is sent, see README.md).
 *
 * The interview: the user (player career, when the best or a key player of the team) or the coach (manager career)
 * gets two or three questions, three answers each (humble, confident, cocky). The answers move the fans, the team's
 * mood, the coach's (or the board's) view, a rival's view and bring a reaction on Y, all through ctx.career; the
 * event "commentator:interview" tells the other plugins.
 */
module.exports = function activate(ctx) {
  const log = ctx.log;
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({ memo: E.newMemo(), qmemo: {}, interviews: 0, pending: null, last: null }),
  });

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
      return E.langOf(ctx.game.language());
    } catch (e) {
      return "en";
    }
  };
  /** a { de, en } text through ctx.t (the language packs), else German or English */
  const tObj = (o) => (typeof ctx.t === "function" ? ctx.t(o) : o[lang()] ?? o.en);
  const tr = (de, en, vars) => E.fill(tObj({ de, en }), vars || {});
  const setting = (key, state) => {
    try {
      return ctx.settings.get(key, state);
    } catch (e) {
      return undefined;
    }
  };
  const isPlayer = (state) => ctx.game.careerType(state) === "player";
  // a team wherever the game keeps it: clubs, the World Cup's national teams (state.intl.nations), a duel's sides
  const teamOf = (state, id) => {
    const find = (list) => (Array.isArray(list) ? list.find((t) => t && t.id === id) || null : null);
    return find(state.teams) || find(state.intl && state.intl.nations) || find(state.duels && state.duels.sides) || null;
  };
  /** the user's side of a fixture that the club is not in (the nation in a World Cup match), or null: the game's own
   *  userSideId, else a side whose line-up (the fixture's, or the national team's squad) has the user */
  const gameUserSide = (state, f) =>
    safe("userSideId", () => {
      if (!f) return null;
      const fn = ctx.game.get("league", "userSideId");
      const s = typeof fn === "function" ? fn(state, f) : null;
      if (s != null && (s === f.homeId || s === f.awayId)) return s;
      const uid = state.userPlayerId;
      if (uid == null) return null;
      for (const id of [f.homeId, f.awayId]) {
        const t = teamOf(state, id);
        const lists = [f.lineups && f.lineups[id], t && t.national ? t.lineup : null, t && t.national ? t.playerIds : null];
        if (lists.some((l) => Array.isArray(l) && l.includes(uid))) return id;
      }
      return null;
    }, null);
  const playerOf = (state, id) => (state.players || []).find((p) => p && p.id === id) || null;
  const myTeamId = (state) => (isPlayer(state) ? (playerOf(state, state.userPlayerId) || {}).teamId : state.userTeamId);
  const coachName = (state) => (state.manager && state.manager.name) || tr("Der Coach", "The coach");
  const fixtureOf = (state, id) => (id == null ? null : (state.fixtures || []).find((f) => f && f.id === id) || null);
  const service = (id) => safe(id, () => (ctx.services.has(id) ? ctx.services.get(id) : null), null);
  const casterName = (who) => (who === "color" ? tObj({ de: "Experte", en: "Analyst" }) : tObj({ de: "Kommentar", en: "Play-by-play" }));

  // ------------------------------------------------------------------ what the match is about

  /** the fixture's event (a tournament's own, or the game's) */
  const eventOf = (state, f) => (f.rlcEvent && f.rlcEvent.owner === "tournaments" ? f.rlcEvent : (state.events || []).find((e) => e && e.id === f.eventId) || null);
  /** the players of a side in a fixture: its lineup when it has one, else the roster */
  function sideOf(state, f, teamId) {
    const ids = f.lineups && Array.isArray(f.lineups[teamId]) ? f.lineups[teamId] : null;
    return (state.players || []).filter((p) => p && p.name && !p.retired && (ids ? ids.includes(p.id) : p.teamId === teamId));
  }

  /** the casters' context for a fixture (or a plain one without it) */
  function contextOf(state, f) {
    const player = isPlayer(state);
    const me = player ? playerOf(state, state.userPlayerId) : null;
    const user = me ? me.name : coachName(state);
    // the user's side of this fixture: the club, or the nation in a World Cup match
    const teamId = (f && gameUserSide(state, f)) ?? myTeamId(state);
    const myTeam = teamOf(state, teamId);
    const opponents = tObj({ de: "die Gegner", en: "the opponents" });
    if (!f) return { kind: "other", my: { name: (myTeam && myTeam.name) || user }, their: { name: opponents }, user, stakes: E.stakesOf({}) };
    const kind = f.rlcRanked ? "ranked" : f.rlcShow ? "show" : f.rlcTrial ? "trial" : f.rlcSixMans ? "ranked" : f.rlcRoadCup ? "cup" : "club";
    const oppId = f.homeId === teamId ? f.awayId : f.awayId === teamId ? f.homeId : f.awayId;
    const opp = f.rlcRoadCup && f.rlcRoadCup.realClubId == null ? null : f.rlcSixMans ? null : teamOf(state, oppId);
    const ev = eventOf(state, f);
    const out = { kind, user, my: { name: (myTeam && myTeam.name) || user, id: teamId }, their: { name: (opp && opp.name) || opponents, id: opp ? oppId : null }, event: ev ? ev.name : null };
    // the series so far: a decider, a series point
    const bo = Number(f.bestOf) || 1;
    const need = Math.floor(bo / 2) + 1;
    let sm = 0;
    let so = 0;
    for (const g of Array.isArray(f.games) ? f.games : []) {
      if (!g) continue;
      const a = Number(f.homeId === teamId ? g.homeGoals : g.awayGoals) || 0;
      const b = Number(f.homeId === teamId ? g.awayGoals : g.homeGoals) || 0;
      if (a > b) sm++;
      else if (b > a) so++;
    }
    const decider = bo > 1 && sm === need - 1 && so === need - 1;
    out.seriesPoint = !decider && bo > 1 ? (sm === need - 1 ? "my" : so === need - 1 ? "their" : null) : null;
    // the people across the table: a rival of the user, the best-known one
    const rivals = player ? service("rivals") : null;
    const them = kind === "show" ? [playerOf(state, f.rlcShow.pid)].filter(Boolean) : opp ? sideOf(state, f, oppId) : [];
    for (const p of them) {
      const r = rivals && typeof rivals.rivalry === "function" ? safe("rivalry", () => rivals.rivalry(p.id), null) : null;
      if (r && (r.level === "rival" || r.level === "nemesis")) {
        out.rival = p.name;
        out.rivalId = p.id;
        break;
      }
    }
    const star = them.filter((p) => (Number(p.followers) || 0) >= 50000).sort((a, b) => (Number(b.followers) || 0) - (Number(a.followers) || 0))[0];
    if (star && star.name !== out.rival) {
      out.star = star.name;
      out.starId = star.id;
    }
    if (f.rlcRoadCup) {
      const rc = f.rlcRoadCup;
      out.my.name = rc.myTeam || user;
      out.their.name = rc.oppTeam || opponents;
      out.their.id = rc.realClubId ?? null;
      out.event = rc.eventTitle || out.event;
    }
    if (f.rlcSixMans) {
      const sm = f.rlcSixMans;
      out.my.name = sm.isStacks && sm.blueName ? sm.blueName : tr("Team {name}", "Team {name}", { name: user });
      out.their.name = sm.isStacks && sm.orangeName ? sm.orangeName : opponents;
      out.their.id = null;
      out.event = "RL6Mans";
    }
    if (kind === "ranked" && f.rlcRanked) {
      const mode = Number(f.rlcRanked.mode) || 2;
      out.my.name = mode === 1 ? user : tr("Team {name}", "Team {name}", { name: user });
      const vs = Array.isArray(f.rlcRanked.vs) ? f.rlcRanked.vs.find((x) => x && x.name) : null;
      if (vs && !out.star) out.star = vs.name;
      const rk = f.rlcRanked.rank;
      if (rk && rk.en && !(Number(rk.i) < 0)) out.rank = tObj({ de: rk.de || rk.en, en: rk.en });
      const ranked = service("ranked");
      const standing = ranked && typeof ranked.standing === "function" ? safe("standing", () => ranked.standing(), null) : null;
      const m = Array.isArray(standing) ? standing.find((x) => x && Number(x.mode) === mode) : null;
      out.rankUp = !!(m && Number(m.div) === 4 && !m.placement);
    }
    if (kind === "show") {
      out.my.name = user;
      out.their.name = them[0] ? them[0].name : opponents;
      if (!out.rival && them[0] && f.rlcShow.level) {
        out.rival = them[0].name;
        out.rivalId = them[0].id;
      }
    }
    // a Road cup's fixture is of the stage "cup"; the round has its own name
    const round = String(f.rlcRoadCup?.stage || "").toLowerCase();
    out.stakes = E.stakesOf({ kind, stage: (round && (/^(grand )?final$/.test(round) ? "final" : round)) || f.stage || (ev && ev.stage), eventKind: ev && ev.kind, decider, seriesPoint: out.seriesPoint, rival: !!out.rival, star: !!out.star, rankUp: out.rankUp, rank: out.rank });
    return out;
  }

  // ------------------------------------------------------------------ the live match

  const LINES_KEPT = 60;
  /** the match being commentated: memory only (a restarted hub waits for the next match) */
  let live = null;
  let lineSeq = 0;
  let randSeq = 0;
  function startLive(state, f) {
    const d = store.get(state);
    const context = contextOf(state, f);
    E.nextMatch(d.memo);
    const key = `caster:${f ? f.id : "x"}:${state.currentDate}:${++randSeq}`;
    live = {
      fixtureId: f ? f.id : null,
      context,
      director: E.createDirector(context, { lang: lang(), pace: setting("casterPace", state) || "normal", memo: d.memo, rand: ctx.career.rand(key), t: tObj }),
      score: null,
      rich: false,
      recapped: false,
      finished: false,
      title: `${context.my.name} – ${context.their.name}`,
      lines: [],
    };
    return live;
  }
  const on = (state) => setting("casterOn", state) !== false;

  /** lines said: kept for the side panel, sent to the window and to Rocket League */
  function emit(lines, kind) {
    if (!live || !lines.length) return;
    const out = lines.map((l) => ({ id: ++lineSeq, who: l.who, name: casterName(l.who), kind: kind || l.kind, text: l.text }));
    live.lines.push(...out);
    if (live.lines.length > LINES_KEPT) live.lines.splice(0, live.lines.length - LINES_KEPT);
    safe("push", () => ctx.ui.push("lines", { title: live.title, lines: out }), null);
    if (kind !== "recap") toGame(out);
  }
  /** the lines for our BakkesMod plugin, once it knows the "caster" command (status.json: caster: true) */
  function toGame(lines) {
    const bm = service("bm-plugin");
    if (!bm || typeof bm.status !== "function" || typeof bm.send !== "function") return false;
    const st = safe("bm status", () => bm.status(), null);
    if (!st || !st.alive || st.caster !== true) return false;
    return !!safe("bm send", () => bm.send("caster", { on: true, lang: lang(), lines: lines.map((l) => ({ id: l.id, who: l.who, name: l.name, text: l.text })) }), false);
  }
  /**
   * Our BakkesMod plugin's moment feed: switched on while the casters are (status.json: caster: true), once per
   * Rocket League process, and off again when the setting is turned off. Without it the plugin sends no moments, and
   * without moments there are no lines to send (the stream's score is the other way in, only while streaming).
   */
  let feedPid = null;
  function syncFeed() {
    const bm = service("bm-plugin");
    if (!bm || typeof bm.status !== "function" || typeof bm.send !== "function") return;
    const st = safe("bm status", () => bm.status(), null);
    if (!st || !st.alive || st.caster !== true) {
      if (!st || !st.alive) feedPid = null;
      return;
    }
    const state = ctx.game.state();
    const want = !!state && on(state);
    const pid = st.pid != null ? String(st.pid) : "?";
    // a plugin reloaded inside the same Rocket League starts with its feed off: casterFeed says so
    if (want && (feedPid !== pid || st.casterFeed === false)) {
      if (safe("bm send", () => bm.send("caster", { on: true, lang: lang(), lines: [] }), false)) feedPid = pid;
    } else if (!want && (feedPid || st.casterFeed === true)) {
      if (safe("bm send", () => bm.send("caster", { on: false, lang: lang(), lines: [] }), false)) feedPid = null;
    }
  }
  const feedTimer = setInterval(() => safe("caster feed", () => syncFeed(), null), 3000);
  // never what keeps the process alive (tests, the hub's own quit)
  if (feedTimer && typeof feedTimer.unref === "function") feedTimer.unref();

  function feed(state, events) {
    if (!live || !on(state)) return [];
    const said = [];
    for (const ev of events) said.push(...live.director.feed(ev, Date.now()));
    emit(said);
    return said;
  }

  ctx.events.on("game:match-starting", (e) =>
    safe(
      "match starting",
      () => {
        const state = (e && e.state) || ctx.game.state();
        const f = fixtureOf(state, e && Array.isArray(e.args) ? e.args[0] : undefined);
        const teamId = myTeamId(state);
        // not ours: neither the user's club nor a side the game gives the user (the nation in a World Cup match)
        if (f && !f.rlcRanked && !f.rlcShow && !f.rlcTrial && !f.rlcRoadCup && !f.rlcSixMans && f.homeId !== teamId && f.awayId !== teamId && gameUserSide(state, f) == null) {
          live = null; // the last match's casters must not talk over this one
          return;
        }
        startLive(state, f);
      },
      null
    )
  );
  /** the score of the hub's match in Rocket League: its goals, overtime and the end become calls */
  function onScore(e) {
    const state = ctx.game.state();
    if (!state || !e) return [];
    // a new match in Rocket League without a fixture announced for it (or after the last one ended): a fresh one
    if (!live || (e.start && (live.finished || live.director.state.ended || (live.score && live.score.ended)))) startLive(state, fixtureOf(state, state.pendingMatch));
    if (live.rich) return []; // the plugin tells every moment itself
    const events = E.eventsFromScore(live.score, e);
    live.score = { my: e.my, their: e.their, ot: !!e.ot, ended: !!e.ended };
    return feed(state, events);
  }
  ctx.events.on("bm:stream-score", (e) => safe("live score", () => onScore(e), null));
  /** a moment of the match as it happens, with its player (our BakkesMod plugin, once it sends them) */
  function onMoment(raw) {
    const state = ctx.game.state();
    const ev = E.eventOf(raw);
    if (!state || !ev) return [];
    if (!live || (ev.type === "kickoff" && (live.finished || live.director.state.ended))) startLive(state, fixtureOf(state, state.pendingMatch));
    live.rich = true;
    if (ev.type === "goal" || ev.type === "end") live.score = { ...(live.score || { my: 0, their: 0 }), ended: ev.type === "end" };
    return feed(state, [ev]);
  }
  ctx.events.on("bm:match-event", (raw) => safe("match event", () => onMoment(raw), null));

  /** full time in Rocket League: the casters go through the goals once more */
  function onReport(r) {
    if (!r || r.online) return [];
    const state = ctx.game.state();
    if (!state || !on(state)) return [];
    if (!live) startLive(state, fixtureOf(state, state.pendingMatch));
    if (live.recapped) return [];
    live.recapped = true;
    const f = fixtureOf(state, live.fixtureId);
    const length = (Number(f && f.matchLength) || 5) * 60;
    const lines = E.recapOf(r, live.context, { lang: lang(), memo: store.get(state).memo, rand: ctx.career.rand(`recap:${live.fixtureId}:${++randSeq}`), length, t: tObj });
    emit(lines, "recap");
    keepLast(state);
    return lines;
  }
  ctx.events.on("bm:match-report", (r) => safe("match report", () => onReport(r), null));

  /** the last match's lines stay in the save for the side panel (the newest 40) */
  function keepLast(state) {
    if (!live || !live.lines.length) return;
    store.get(state).last = { title: live.title, date: state.currentDate, lines: live.lines.slice(-40) };
  }

  /** the series is in the save: a recap when the hub played it itself, then the interview */
  function onFinished(state) {
    if (!live || live.finished) return null;
    live.finished = true;
    const f = fixtureOf(state, live.fixtureId);
    if (f && !live.score && !live.recapped && on(state)) {
      // no score came from Rocket League: the hub played it, one line per game
      const teamId = gameUserSide(state, f) ?? myTeamId(state);
      const home = f.homeId === teamId;
      const games = (Array.isArray(f.games) ? f.games : []).map((g) => g && { my: home ? g.homeGoals : g.awayGoals, their: home ? g.awayGoals : g.homeGoals, ot: !!g.overtime });
      emit(E.recapOfFixture(games, live.context, { lang: lang(), memo: store.get(state).memo, rand: ctx.career.rand(`recap:${f.id}:${++randSeq}`), t: tObj }), "recap");
    }
    keepLast(state);
    return f ? maybeInterview(state, f) : null;
  }
  ctx.events.on("game:match-finished", ({ state, ok }) => safe("match finished", () => ok !== false && onFinished(state || ctx.game.state()), null));

  // ------------------------------------------------------------------ the interview

  /** the result of a fixture from the user's side */
  function resultOf(state, f) {
    const teamId = gameUserSide(state, f) ?? myTeamId(state);
    const home = f.homeId === teamId;
    const games = (Array.isArray(f.games) ? f.games : []).filter(Boolean);
    const bo = Number(f.bestOf) || games.length || 1;
    const mine = Number(home ? f.homeWins : f.awayWins) || 0;
    const theirs = Number(home ? f.awayWins : f.homeWins) || 0;
    const last = games[games.length - 1] || null;
    const gl = last ? { my: Number(home ? last.homeGoals : last.awayGoals) || 0, their: Number(home ? last.awayGoals : last.homeGoals) || 0 } : { my: mine, their: theirs };
    const series = bo > 1;
    const won = series ? mine > theirs : gl.my > gl.their;
    // behind in the series at some point (or, live, in the game) and still won
    let behind = false;
    let a = 0;
    let b = 0;
    for (const g of games) {
      const x = Number(home ? g.homeGoals : g.awayGoals) || 0;
      const y = Number(home ? g.awayGoals : g.homeGoals) || 0;
      if (x > y) a++;
      else if (y > x) b++;
      if (b > a) behind = true;
    }
    if (!series && live && live.director) behind = live.director.state.down.my >= 1;
    return {
      teamId,
      home,
      won,
      score: series ? `${mine}:${theirs}` : `${gl.my}:${gl.their}`,
      margin: series ? Math.abs(mine - theirs) : Math.abs(gl.my - gl.their),
      ot: !!(last && last.overtime),
      comeback: won && behind,
      lines: (g) => (home ? g.homeLines : g.awayLines),
      games,
    };
  }

  function maybeInterview(state, f) {
    if (setting("interviews", state) === false) return null;
    if (f.rlcRanked || f.rlcShow || f.rlcTrial || f.rlcSixMans || (f.rlcRoadCup && f.rlcRoadCup.tier === "G")) return null; // career matches only (a club's fixture, a tournament)
    const r = resultOf(state, f);
    if (f.homeId !== r.teamId && f.awayId !== r.teamId) return null;
    if (!(Number(f.homeWins) || Number(f.awayWins) || r.games.length)) return null; // not played
    const ctxt = live && live.fixtureId === f.id ? live.context : contextOf(state, f);
    const ev = eventOf(state, f);
    const stage = String(f.stage || (ev && ev.stage) || "");
    const final = stage === "final" || stage === "grand-final";
    const big = final || (ctxt.stakes && ctxt.stakes.level >= 2.5) || !!(f.rlcEvent && f.rlcEvent.owner === "tournaments") || (ev && (ev.kind === "major" || ev.kind === "worlds" || ev.kind === "lcq"));
    const rand = ctx.career.rand(`interview:${f.id}:${state.currentDate}`);
    // after a big match always; after an everyday one now and then
    if (!big && rand() >= 0.4) return null;
    const player = isPlayer(state);
    let best = false;
    if (player) {
      const ranked = E.rankSide(r.games, r.lines);
      if (ranked.length) {
        if (!E.userIsKey(ranked, state.userPlayerId)) return null;
        best = ranked[0].id === state.userPlayerId;
      } else if (!big) return null;
    }
    const d = store.get(state);
    const n = (Number(d.interviews) || 0) + 1;
    const iv = E.interviewFor(
      { who: player ? "player" : "coach", won: r.won, margin: r.margin, score: r.score, ot: r.ot, comeback: r.comeback, title: r.won && final, best, rival: ctxt.rival, star: ctxt.star, opp: ctxt.their.name, event: ctxt.event, big },
      { lang: lang(), rand, qmemo: d.qmemo, n, t: tObj }
    );
    if (!iv.questions.length) return null;
    d.interviews = n;
    for (const q of iv.questions) d.qmemo[q.key] = n;
    for (const [k, at] of Object.entries(d.qmemo)) if (n - (Number(at) || 0) > 10) delete d.qmemo[k];
    const me = player ? playerOf(state, state.userPlayerId) : null;
    d.pending = {
      id: `iv:${f.id}`,
      fixtureId: f.id,
      date: state.currentDate,
      who: iv.who,
      name: me ? me.name : coachName(state),
      teamId: r.teamId,
      oppId: ctxt.their.id == null ? null : ctxt.their.id,
      opp: ctxt.their.name,
      rivalId: ctxt.rivalId == null ? null : ctxt.rivalId,
      starId: ctxt.starId == null ? null : ctxt.starId,
      won: r.won,
      score: r.score,
      big: !!big,
      title: r.won && final ? ctxt.event : null,
      intro: iv.intro,
      questions: iv.questions,
    };
    log.info(`interview after ${ctxt.my.name} – ${ctxt.their.name} (${r.score}): ${iv.questions.map((q) => q.key).join(", ")}`);
    safe("push", () => ctx.ui.push("interview", pendingOut(d.pending)), null);
    return d.pending;
  }
  const pendingOut = (p) => (p ? { id: p.id, who: p.who, name: p.name, opp: p.opp, won: p.won, score: p.score, big: p.big, title: p.title, intro: p.intro, questions: p.questions } : null);

  /** the answers: they move the fans, the team, the coach or the board, a rival; Y reacts */
  function answer(state, p) {
    const d = store.get(state);
    const iv = d.pending;
    if (!iv || iv.id !== (p && p.id)) return { ok: false, error: tr("Dieses Interview ist vorbei.", "That interview is over.") };
    const tones = Array.isArray(p.tones) ? p.tones.slice(0, iv.questions.length) : [];
    if (tones.length !== iv.questions.length || !tones.every((x) => E.TONES.includes(x))) return { ok: false, error: tr("Bitte beantworte jede Frage.", "Please answer every question.") };
    const fx = E.effectsOf(tones, iv.won);
    const why = "commentator: post-match interview";
    const relate = (a, b, n) => n && safe("relate", () => ctx.career.relate(a, b, n, why), null);
    const squad = (state.players || []).filter((x) => x && !x.retired && x.teamId === iv.teamId && x.id !== state.userPlayerId);
    if (iv.who === "player") {
      const u = state.userPlayerId;
      relate("fans", u, fx.fans);
      relate(`coach:${iv.teamId}`, u, fx.coach);
      // what the team-mates think of the user, and their mood
      for (const m of squad) relate(m.id, u, fx.team);
      for (const m of squad) safe("morale", () => ctx.career.morale(m, fx.team), null);
      if (iv.rivalId != null) relate(iv.rivalId, u, fx.rival);
      else if (iv.starId != null && fx.rival < 0) relate(iv.starId, u, fx.rival / 2);
    } else {
      const coach = `coach:${iv.teamId}`;
      relate("fans", coach, fx.fans);
      relate(`club:${iv.teamId}`, coach, fx.coach); // the board
      for (const m of squad) relate(m.id, coach, fx.team);
      for (const m of squad) safe("morale", () => ctx.career.morale(m, fx.team), null);
      if (iv.oppId != null) relate(`coach:${iv.oppId}`, coach, fx.rival);
    }
    // the line people quote: the answer of the loudest tone
    const tone = E.loudest(tones);
    const qi = tones.indexOf(tone);
    const quote = iv.questions[qi].answers.find((a) => a.tone === tone).text;
    const rand = ctx.career.rand(`reaction:${iv.id}`);
    let post = null;
    if (fx.buzz >= 1 || iv.big) {
      const r = E.reactionOf(tone, iv.name, quote, { lang: lang(), rand, t: tObj });
      post = r.text;
      safe("post", () => ctx.career.post({ kind: "fan", authorId: -1, name: r.handle, handle: r.handle, club: "", followers: 2000 + Math.floor(rand() * 40000), verified: false, text: r.text }, state), null);
    }
    safe("remember", () => ctx.career.remember({ type: "interview", players: iv.who === "player" ? [state.userPlayerId] : [], teams: [iv.teamId], text: `${iv.name}: "${quote}"`, tone }), null);
    ctx.events.emit("commentator:interview", { fixtureId: iv.fixtureId, who: iv.who, tones, tone, won: iv.won, effects: fx, quote });
    d.pending = null;
    log.info(`interview answered (${tones.join(", ")}): fans ${fx.fans}, team ${fx.team}, coach ${fx.coach}, rival ${fx.rival}`);
    return { ok: true, effects: fx, tone, quote, post };
  }
  /** no interview today: the fans notice a little (player career) */
  function skip(state, p) {
    const d = store.get(state);
    if (!d.pending || d.pending.id !== (p && p.id)) return { ok: false };
    if (d.pending.who === "player") safe("relate", () => ctx.career.relate("fans", state.userPlayerId, -0.5, "commentator: skipped the interview"), null);
    d.pending = null;
    return { ok: true };
  }
  // a waiting interview is gone the next day
  ctx.events.on("game:day-advanced", ({ state }) =>
    safe(
      "day",
      () => {
        const d = store.get(state);
        if (d.pending && d.pending.date && d.pending.date < state.currentDate) d.pending = null;
      },
      null
    )
  );

  // ------------------------------------------------------------------ the window

  ctx.actions.register("view", () =>
    safe(
      "view",
      () => {
        const state = ctx.game.state();
        if (!state) return { ok: false };
        const d = store.get(state);
        return {
          ok: true,
          on: on(state),
          live: live && !live.finished ? { title: live.title, lines: live.lines.slice(-40) } : null,
          last: live && live.lines.length ? { title: live.title, date: state.currentDate, lines: live.lines.slice(-40) } : d.last,
          pending: pendingOut(d.pending),
          inGame: !!safe("bm status", () => {
            const bm = service("bm-plugin");
            const st = bm && typeof bm.status === "function" ? bm.status() : null;
            return st && st.alive && st.caster === true;
          }, false),
        };
      },
      { ok: false }
    )
  );
  ctx.actions.register("answer", (p) => safe("answer", () => answer(ctx.game.state(), p || {}), { ok: false }));
  ctx.actions.register("skip", (p) => safe("skip", () => skip(ctx.game.state(), p || {}), { ok: false }));
  ctx.ui.snapshot((state) => safe("snapshot", () => ({ pending: !!store.get(state).pending, live: !!(live && !live.finished && live.lines.length) }), null));

  ctx.services.provide("commentator", {
    version: 1,
    /** the casters' lines of the current (or last) match, oldest first: [{ id, who, name, kind, text }] */
    lines: () => (live ? live.lines.slice() : []),
    /** the interview waiting for the user's answers, or null */
    pending: (state) => safe("pending", () => pendingOut(store.get(state || ctx.game.state()).pending), null),
  });

  return { contextOf, startLive, onScore, onMoment, onReport, onFinished, maybeInterview, answer, skip, live: () => live };
};
