"use strict";

/**
 * The Esports World Cup (3v3, clubs) of a manager career, between Major 2 and the RLCS Last Chance Qualifier.
 *
 *   - after Major 2: 15 clubs are invited (the holder, then the best of every region by RLCS points, then the
 *     ranking), the next 16 play the EWC Last Chance Qualifier (single elimination) a few days before;
 *   - the LCQ winner completes the field of 16: two GSL groups of 8, then 8 clubs in single elimination with a
 *     third place match;
 *   - $1,000,000 prize pool ($400K for the winner), fame for the champion, a bonus target from the board.
 *
 * Pure logic on the career state; everything that talks to the game (mails, money, followers) goes through `fx`.
 */

const E = require("./engine");
const { addDays, cmpDate, daysBetween } = E.dates;

const INVITES = 15;
const LCQ_FIELD = 16;
/** invitations per region after the holder; regions not listed get one */
const REGION_SLOTS = { eu: 3, na: 3, mena: 3, sam: 2, oce: 1, apac: 1, ssa: 1 };
/** prize money in dollars by place (a place without its own line shares the line above: 5th-8th, 9th-12th ...) */
const PRIZES = { 1: 400000, 2: 200000, 3: 110000, 4: 70000, 5: 30000, 9: 15000, 13: 10000 };
const LCQ_PRIZES = { 1: 25000, 2: 15000, 3: 10000, 5: 5000, 9: 2500 };
const POOL = 1000000;
const LCQ_POOL = 100000;
/** days: the EWC starts this long before the RLCS LCQ and lasts 5 days; its own LCQ is 5 days earlier, 3 days long */
const EWC_BEFORE_LCQ = 10;
const EWC_DAYS = 5;
const QUALI_BEFORE = 5;
const QUALI_DAYS = 3;
/** series lengths of the game's settings (same meaning as the career's "series length") */
const SERIES = {
  quick: { group: 1, regional: 1, international: 3, worldsFinal: 3 },
  shortened: { group: 3, regional: 3, international: 5, worldsFinal: 7 },
  authentic: { group: 5, regional: 7, international: 7, worldsFinal: 7 },
};

const L = (de, en) => ({ de, en });
const TEXT = {
  ewc: "Esports World Cup",
  lcq: "EWC Last Chance Qualifier",
  inviteTitle: L("Esports World Cup: die Einladungen", "Esports World Cup: the invitations"),
  invHolder: L("Als Titelverteidiger ist der Club an die Esports World Cup eingeladen.", "As the holders, the club is invited to the Esports World Cup."),
  invRegion: L("Der Club ist als einer der besten seiner Region an die Esports World Cup eingeladen.", "The club is invited to the Esports World Cup as one of the best in its region."),
  invRanking: L("Der Club ist dank seiner RLCS-Punkte an die Esports World Cup eingeladen.", "The club is invited to the Esports World Cup thanks to its RLCS points."),
  invWhen: L("16 Teams, 1'000'000 $ Preisgeld, ab {date}. Das Board gibt dir ein Bonusziel: der Titel.", "16 teams, a $1,000,000 prize pool, from {date}. The board sets you a bonus target: the title."),
  invLcq: L(
    "Für eine direkte Einladung hat es nicht gereicht, aber der Club spielt ab {date} den EWC Last Chance Qualifier. Nur der Sieger fährt an die Esports World Cup.",
    "The club missed a direct invitation, but it plays the EWC Last Chance Qualifier from {date}. Only the winner goes to the Esports World Cup."
  ),
  invNone: L("Der Club ist diese Saison nicht unter den 16 Teams der Esports World Cup.", "The club is not among the 16 teams of the Esports World Cup this season."),
  resultsTitle: L("{event}: die Resultate", "{event}: the results"),
  lcqWon: L("{club} gewinnt den {event} ({score} im Final) und holt den letzten Platz an der Esports World Cup.", "{club} won the {event} ({score} in the final) and takes the last place at the Esports World Cup."),
  lcqYouWon: L("Der Club gewinnt den {event} und fährt an die Esports World Cup!", "The club won the {event} and goes to the Esports World Cup!"),
  finished: L("Der Club beendet das Turnier auf Rang {n}.", "The club finished {place}."),
  prize: L("Preisgeld für den Club: {money}.", "Prize money for the club: {money}."),
  ewcWon: L("{club} gewinnt die Esports World Cup, {score} im Final.", "{club} won the Esports World Cup, {score} in the final."),
  ewcYouWon: L("Der Club gewinnt die Esports World Cup, {score} im Final!", "The club won the Esports World Cup, {score} in the final!"),
  boardTitle: L("Das Board ist begeistert", "The board is delighted"),
  boardBody: L("Weltmeister an der Esports World Cup: Das Bonusziel ist erreicht, der Druck auf dich sinkt.", "Esports World Cup champions: the bonus target is met and the pressure on you eases."),
  newsHead: L("{club} gewinnt die Esports World Cup", "{club} win the Esports World Cup"),
  newsBody: L("{club} schlägt {runner} im Final ({score}) und nimmt {money} mit nach Hause.", "{club} beat {runner} in the final ({score}) and take home {money}."),
  newsLcqHead: L("{club} gewinnt den EWC Last Chance Qualifier", "{club} win the EWC Last Chance Qualifier"),
  newsLcqBody: L("{club} holt sich den letzten Platz an der Esports World Cup.", "{club} take the last place at the Esports World Cup."),
};

// ------------------------------------------------------------------ helpers on the career

const team = (state, id) => (state.teams || []).find((t) => t && t.id === id) || null;
const player = (state, id) => (state.players || []).find((p) => p && p.id === id) || null;
const points = (state, id) => (state.ranking && Number(state.ranking[id])) || 0;
function level(state, t) {
  const ps = (t.playerIds || []).map((id) => player(state, id)).filter((p) => p && !p.retired);
  const r = ps.map((p) => (Number(p.rating) || 0) + (Number(p.form) || 0)).sort((a, b) => b - a).slice(0, 3);
  return r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0;
}
/** clubs that can play: not national teams, with a region and three players */
function clubs(state) {
  return (state.teams || [])
    .filter((t) => t && !t.national && !t.duelSide && t.region && (t.playerIds || []).filter((id) => {
      const p = player(state, id);
      return p && !p.retired;
    }).length >= 3)
    .sort((a, b) => points(state, b.id) - points(state, a.id) || level(state, b) - level(state, a) || a.id - b.id);
}

/** the RLCS events the EWC hangs on: the last Major and the LCQ of the season */
function anchors(state) {
  const evs = Array.isArray(state.events) ? state.events : [];
  const majors = evs.filter((e) => e && e.kind === "major" && e.startDate).sort((a, b) => cmpDate(a.startDate, b.startDate));
  const major = majors[majors.length - 1] || null;
  const lcq = evs.find((e) => e && e.kind === "lcq" && e.startDate) || null;
  return { major, lcq };
}

function seriesOf(state, env, kind, stage) {
  if (env && typeof env.bestOfFor === "function") {
    try {
      const n = env.bestOfFor(kind, stage, state.seriesLength);
      if (n > 0) return n;
    } catch (e) {
      /* the table below */
    }
  }
  const s = SERIES[state.seriesLength] || SERIES.shortened;
  if (stage === "group") return s.group;
  if (kind === "worlds" && stage === "final") return s.worldsFinal;
  return kind === "worlds" ? s.international : s.regional;
}

/** series length of a slot: "authentic" = Bo5 groups, Bo7 elimination matches and playoffs; "career" = the career's own lengths */
function bestOf(state, env, ev, s) {
  const authentic = (env && env.bestOf) !== "career";
  if (ev.key === "lcq") {
    if (authentic) return s.stage === "final" ? 7 : 5;
    return seriesOf(state, env, "lcq", s.stage === "final" ? "final" : "playoff");
  }
  if (s.stage === "group") return authentic ? (s.eliminates ? 7 : 5) : seriesOf(state, env, "worlds", "group");
  if (authentic) return 7;
  return seriesOf(state, env, "worlds", s.stage === "final" ? "final" : "playoff");
}

// ------------------------------------------------------------------ the season plan

function newData() {
  return { season: null, events: [], holder: null, history: [], imported: false };
}

/**
 * Make sure this season's LCQ and EWC exist (dates hang on Major 2 and the RLCS LCQ).
 * Events already past when the plugin first sees them are skipped, not played in one go.
 */
function plan(state, data, env) {
  if (!data.imported) importOld(state, data);
  if (data.season === state.season && data.events.length) return data;
  if (data.season === state.season && data.noRoom) return data;
  const { major, lcq } = anchors(state);
  data.season = state.season;
  data.events = [];
  data.invites = null;
  data.lcqField = null;
  data.noRoom = false;
  if (!major || !lcq) {
    data.noRoom = true;
    return data;
  }
  const start = addDays(lcq.startDate, -EWC_BEFORE_LCQ);
  const qStart = addDays(start, -QUALI_BEFORE);
  if (cmpDate(qStart, major.endDate) <= 0) {
    data.noRoom = true;
    return data;
  }
  const mk = (key, name, from, days) => ({
    id: `ewc${state.season}${key}`,
    key,
    name,
    season: state.season,
    startDate: from,
    endDate: addDays(from, days - 1),
    stage: "pending",
    field: [],
    groups: [],
    slots: [],
    playoffPrefix: key === "lcq" ? `XLCQ${state.season}P` : `XEWC${state.season}P`,
    playoffSeeds: [],
    placings: [],
  });
  const q = mk("lcq", TEXT.lcq, qStart, QUALI_DAYS);
  const w = mk("ewc", TEXT.ewc, start, EWC_DAYS);
  const today = state.currentDate;
  if (today && cmpDate(today, q.startDate) > 0) q.stage = "skipped";
  if (today && cmpDate(today, w.startDate) > 0) w.stage = "skipped";
  if (w.stage === "skipped") q.stage = "skipped";
  data.events = [q, w];
  return data;
}

/** A save that ran the old "Esports World Cup" addon: take over its holder (read only). */
function importOld(state, data) {
  data.imported = true;
  const old = state.rlcModes && state.rlcModes.ewc;
  if (data.holder == null && old && old.champion != null && team(state, old.champion)) data.holder = old.champion;
}

/** the EWC event a club is invited to or plays in and that is not over (its name), else null */
function clubBusy(data, teamId) {
  const open = (data.events || []).filter((e) => e.stage !== "done" && e.stage !== "skipped");
  const asked = (e) => (e.key === "lcq" ? data.lcqField || [] : (data.invites || []).map((r) => r.teamId));
  const hit = open.find((e) => (e.field || []).includes(teamId) || asked(e).includes(teamId));
  return hit ? hit.name : null;
}

const eventOf = (data, key) => (data.events || []).find((e) => e.key === key) || null;

/** invitations: the holder, then every region's best by RLCS points, then the ranking; the next 16 play the LCQ */
function invitations(state, data) {
  const list = clubs(state);
  const taken = new Set();
  const invites = [];
  const take = (t, why) => {
    if (t && !taken.has(t.id) && invites.length < INVITES) {
      taken.add(t.id);
      invites.push({ teamId: t.id, why });
    }
  };
  if (data.holder != null) take(list.find((t) => t.id === data.holder), "holder");
  const regions = (state.regions || []).map((r) => r.id).filter(Boolean);
  for (const r of regions.length ? regions : [...new Set(list.map((t) => t.region))]) {
    const n = REGION_SLOTS[r] != null ? REGION_SLOTS[r] : 1;
    list.filter((t) => t.region === r && !taken.has(t.id)).slice(0, n).forEach((t) => take(t, "region"));
  }
  for (const t of list) take(t, "ranking");
  const lcq = list.filter((t) => !taken.has(t.id)).slice(0, LCQ_FIELD).map((t) => t.id);
  return { invites, lcq };
}

/** seed a field by RLCS points (then level) */
function seeded(state, ids) {
  return ids.slice().sort((a, b) => {
    const ta = team(state, a);
    const tb = team(state, b);
    return points(state, b) - points(state, a) || (tb ? level(state, tb) : 0) - (ta ? level(state, ta) : 0) || a - b;
  });
}

function drawLcq(state, data, ev, env, lib) {
  const field = seeded(state, data.lcqField || []);
  if (field.length < 2) {
    ev.stage = "skipped";
    return;
  }
  const size = field.length >= 16 ? 16 : field.length >= 8 ? 8 : field.length >= 4 ? 4 : 2;
  ev.field = field.slice(0, size);
  ev.slots = E.singleElim(ev.playoffPrefix, size, {});
  const rounds = Math.max(...ev.slots.map((s) => s.round)) + 1;
  for (const s of ev.slots) {
    // first round on day 1, the second on day 2, everything after on the last day
    s.day = Math.min(QUALI_DAYS - 1, s.round);
    if (rounds <= 2) s.day = s.round === rounds - 1 ? QUALI_DAYS - 1 : 0;
    s.bestOf = bestOf(state, env, ev, s);
  }
  ev.playoffSeeds = ev.field.slice();
  ev.stage = "playoffs";
}

function playoffSlots(prefix) {
  const id = (x) => `${prefix}-${x}`;
  const S = (n) => ({ seed: n });
  const W = (x) => ({ from: id(x), take: "winner" });
  const Lo = (x) => ({ from: id(x), take: "loser" });
  const mk = (x, stage, a, b, extra) => Object.assign({ id: id(x), stage, bestOf: 7, a, b, eliminates: true }, extra || {});
  // seeds: [A1, B1, A2, B2, A3, B3, A4, B4]; group winners meet the other group's 4th, 2nd meets 3rd
  return [
    mk("qf1", "quarter", S(0), S(7), { place: { lose: 5 } }),
    mk("qf2", "quarter", S(3), S(4), { place: { lose: 5 } }),
    mk("qf3", "quarter", S(1), S(6), { place: { lose: 5 } }),
    mk("qf4", "quarter", S(2), S(5), { place: { lose: 5 } }),
    mk("sf1", "semi", W("qf1"), W("qf2"), { eliminates: false }),
    mk("sf2", "semi", W("qf3"), W("qf4"), { eliminates: false }),
    mk("third", "third", Lo("sf1"), Lo("sf2"), { place: { win: 3, lose: 4 } }),
    mk("final", "final", W("sf1"), W("sf2"), { place: { win: 1, lose: 2 }, decides: true }),
  ];
}

function drawEwc(state, data, ev, env, lib) {
  const lcqEv = eventOf(data, "lcq");
  const inv = data.invites || invitations(state, data);
  const ids = inv.invites.map((x) => x.teamId).filter((id) => team(state, id));
  let last = lcqEv && lcqEv.stage === "done" && lcqEv.championId != null ? lcqEv.championId : null;
  if (last == null || ids.includes(last)) {
    // no LCQ this season: the next club by RLCS points takes the place
    const next = (data.lcqField && data.lcqField.length ? seeded(state, data.lcqField) : clubs(state).map((t) => t.id)).find((id) => !ids.includes(id));
    last = next != null ? next : null;
    ev.lastBy = "ranking";
  } else ev.lastBy = "lcq";
  if (last != null) ids.push(last);
  if (ids.length < 8) {
    ev.stage = "skipped";
    return;
  }
  ev.field = seeded(state, ids).slice(0, 16);
  ev.qual = Object.fromEntries(inv.invites.map((x) => [x.teamId, x.why]));
  if (last != null) ev.qual[last] = ev.lastBy === "lcq" ? "lcq" : "ranking";
  const groups = E.serpentine(ev.field, 2, 8);
  ev.groups = [];
  ev.slots = [];
  ["A", "B"].forEach((letter, i) => {
    const prefix = `XEWC${state.season}${letter}`;
    ev.groups.push({ prefix, letter, seeds: groups[i] });
    ev.slots = ev.slots.concat(lib.gsl8(prefix, 5));
  });
  for (const s of ev.slots) {
    const x = s.id.slice(s.id.lastIndexOf("-") + 1);
    s.day = /^open/.test(x) ? 0 : /^(win|elim)/.test(x) ? 1 : 2;
    // places of the clubs that go out in the groups
    if (/^dec/.test(x)) s.place = { lose: 9 };
    if (/^elim/.test(x)) s.place = { lose: 13 };
  }
  for (const s of playoffSlots(ev.playoffPrefix)) {
    s.day = s.stage === "quarter" ? 3 : 4;
    ev.slots.push(s);
  }
  for (const s of ev.slots) s.bestOf = bestOf(state, env, ev, s);
  ev.stage = "groups";
}

// ------------------------------------------------------------------ the day

/**
 * Run the EWC for the career's current date. Called after every pass of the game's own event processing,
 * so new fixtures are played the same day (like the game's own events).
 * @param {any} state
 * @param {any} data  the plugin's career data
 * @param {{ lib: any, fx: any, bestOf?: string, bestOfFor?: Function, lcq?: boolean, prizes?: boolean, fame?: boolean, board?: boolean, moneyScale?: number }} env
 */
function progress(state, data, env) {
  plan(state, data, env);
  if (!data.events.length) return [];
  const lib = env.lib;
  const done = [];
  const today = state.currentDate;
  const { major } = anchors(state);
  const lcqEv = eventOf(data, "lcq");
  const ewcEv = eventOf(data, "ewc");

  // the invitations, once Major 2 is over
  const majorOver = major && (major.stage === "done" || cmpDate(today, major.endDate) > 0);
  if (!data.invites && majorOver && ewcEv.stage !== "skipped") {
    data.invites = invitations(state, data);
    data.lcqField = data.invites.lcq.slice();
    if (env.lcq === false && lcqEv.stage === "pending") lcqEv.stage = "skipped";
    inviteMail(state, data, env);
  }
  // the LCQ is drawn with the invitations
  if (lcqEv.stage === "pending" && data.invites) drawLcq(state, data, lcqEv, env, lib);
  // the EWC groups once the LCQ has its winner (or there is none)
  if (ewcEv.stage === "pending" && data.invites && (lcqEv.stage === "done" || lcqEv.stage === "skipped")) drawEwc(state, data, ewcEv, env, lib);

  for (const ev of [lcqEv, ewcEv]) {
    if (ev.stage !== "groups" && ev.stage !== "playoffs") continue;
    const res = E.step(state, ev, {
      lib,
      mark: (e, s) => ({ rlcEvent: { owner: "ewc", event: e.id, name: e.name, stage: s.stage, group: groupLetter(e, s), arena: e.key === "ewc" ? "worlds" : "open" } }),
    });
    if (res.finished) {
      finish(state, data, ev, env);
      done.push(ev);
      // the EWC can be drawn the moment its LCQ is over
      if (ev === lcqEv && ewcEv.stage === "pending") return done.concat(progress(state, data, env));
    }
  }
  return done;
}

function groupLetter(ev, s) {
  const g = (ev.groups || []).find((x) => s.id.indexOf(x.prefix + "-") === 0);
  return g ? g.letter : null;
}

function scoreOf(ev, s) {
  if (!s || !s.score) return "";
  return `${Math.max(...s.score)}-${Math.min(...s.score)}`;
}

function finish(state, data, ev, env) {
  const fx = env.fx;
  const table = ev.key === "lcq" ? LCQ_PRIZES : PRIZES;
  const scale = env.moneyScale || 1;
  const order = E.placings(ev);
  ev.placings = order.map((x) => ({ teamId: x.teamId, place: x.place, prize: env.prizes === false ? 0 : Math.round(E.prizeFor(table, x.place) * scale) }));
  for (const p of ev.placings) if (p.prize) fx.pay(p.teamId, p.prize, ev.name);
  const final = ev.slots.find((s) => s.id === `${ev.playoffPrefix}-final`);
  ev.championId = final ? final.winner : null;
  ev.runnerUpId = final ? (final.winner === final.teamA ? final.teamB : final.teamA) : null;
  ev.finalScore = scoreOf(ev, final);
  ev.stage = "done";
  const me = state.userTeamId;
  const mine = ev.placings.find((p) => p.teamId === me) || null;
  const champ = team(state, ev.championId);
  const vars = { club: champ ? champ.name : "?", event: ev.name, score: ev.finalScore };
  if (ev.key === "lcq") {
    if (champ) fx.news({ teamId: champ.id, headline: fx.say(TEXT.newsLcqHead, vars), body: fx.say(TEXT.newsLcqBody, vars) });
    if (mine) {
      let body = mine.place === 1 ? fx.say(TEXT.lcqYouWon, vars) : fx.say(TEXT.lcqWon, vars) + " " + fx.say(TEXT.finished, { n: mine.place, place: fx.ordinal(mine.place) });
      if (mine.prize) body += " " + fx.say(TEXT.prize, { money: fx.money(mine.prize) });
      fx.mail(fx.say(TEXT.resultsTitle, { event: ev.name }), body);
    }
    return;
  }
  // the Esports World Cup itself
  data.holder = ev.championId;
  if (champ && env.fame !== false) {
    fx.fame(champ.id, 1);
    if (ev.runnerUpId != null) fx.fame(ev.runnerUpId, 0.4);
  }
  const runner = team(state, ev.runnerUpId);
  const champPrize = (ev.placings[0] && ev.placings[0].prize) || 0;
  if (champ) fx.news({ teamId: champ.id, headline: fx.say(TEXT.newsHead, vars), body: fx.say(TEXT.newsBody, Object.assign({ runner: runner ? runner.name : "?", money: fx.money(champPrize) }, vars)) });
  if (mine) {
    let body = mine.place === 1 ? fx.say(TEXT.ewcYouWon, vars) : fx.say(TEXT.ewcWon, vars) + " " + fx.say(TEXT.finished, { n: mine.place, place: fx.ordinal(mine.place) });
    if (mine.prize) body += " " + fx.say(TEXT.prize, { money: fx.money(mine.prize) });
    fx.mail(fx.say(TEXT.resultsTitle, { event: ev.name }), body);
    ev.judged = { target: 1, place: mine.place, met: mine.place === 1 };
    if (mine.place === 1 && env.board !== false) {
      fx.board(-1);
      fx.mail(fx.say(TEXT.boardTitle), fx.say(TEXT.boardBody));
    }
  }
  data.history.push({ season: ev.season, champion: ev.championId, runnerUp: ev.runnerUpId, score: ev.finalScore, mine: mine ? mine.place : null });
  if (data.history.length > 30) data.history.splice(0, data.history.length - 30);
}

function inviteMail(state, data, env) {
  const fx = env.fx;
  const me = state.userTeamId;
  const ewcEv = eventOf(data, "ewc");
  const lcqEv = eventOf(data, "lcq");
  const mine = data.invites.invites.find((x) => x.teamId === me);
  // without an LCQ the last place goes to the next club by RLCS points
  const lastByRanking = lcqEv.stage === "skipped" && data.lcqField.length ? seeded(state, data.lcqField)[0] : null;
  let body;
  if (mine || lastByRanking === me) {
    const why = !mine ? TEXT.invRanking : mine.why === "holder" ? TEXT.invHolder : mine.why === "region" ? TEXT.invRegion : TEXT.invRanking;
    body = fx.say(why) + " " + fx.say(TEXT.invWhen, { date: fx.date(ewcEv.startDate) });
  } else if (data.invites.lcq.includes(me) && lcqEv.stage !== "skipped") body = fx.say(TEXT.invLcq, { date: fx.date(lcqEv.startDate) });
  else body = fx.say(TEXT.invNone);
  fx.mail(fx.say(TEXT.inviteTitle), body);
}

// ------------------------------------------------------------------ what the window shows

/** where the user's club stands: "invited" | "lcq" | "out" | "in" (in the EWC) | "eliminated" | "done" | null */
function myStatus(state, data) {
  const me = state.userTeamId;
  const lcqEv = eventOf(data, "lcq");
  const ewcEv = eventOf(data, "ewc");
  if (!ewcEv) return null;
  if (ewcEv.stage === "done") {
    const p = ewcEv.placings.find((x) => x.teamId === me);
    return p ? { status: "done", place: p.place } : { status: "out" };
  }
  if (ewcEv.field && ewcEv.field.includes(me)) return { status: E.eliminated(ewcEv, me) ? "eliminated" : "in" };
  if (!data.invites) return { status: "later" };
  if (data.invites.invites.some((x) => x.teamId === me)) return { status: "invited" };
  if (lcqEv && lcqEv.field && lcqEv.field.includes(me)) {
    if (lcqEv.stage === "done") return { status: "out" };
    return { status: E.eliminated(lcqEv, me) ? "lcq-out" : "lcq" };
  }
  return { status: "out" };
}

/** the data the window needs (small: ids, the window has the clubs) */
function view(state, data, env) {
  if (!data || !data.events || !data.events.length) return { season: state.season, off: true, noRoom: !!data.noRoom, holder: data ? data.holder : null };
  const lib = env.lib;
  const scale = env.moneyScale || 1;
  const evs = data.events.map((ev) => ({
    id: ev.id,
    key: ev.key,
    name: ev.name,
    startDate: ev.startDate,
    endDate: ev.endDate,
    stage: ev.stage,
    field: ev.field,
    qual: ev.qual || null,
    groups: (ev.groups || []).map((g) => ({ letter: g.letter, prefix: g.prefix, seeds: g.seeds, table: ev.stage === "pending" ? [] : E.groupTable(ev, g, lib) })),
    slots: (ev.slots || []).map((s) => ({ id: s.id, stage: s.stage, bestOf: s.bestOf, day: s.day, a: s.teamA != null ? s.teamA : null, b: s.teamB != null ? s.teamB : null, ra: s.a, rb: s.b, winner: s.winner != null ? s.winner : null, score: s.score || null, fixtureId: s.fixtureId || null })),
    playoffPrefix: ev.playoffPrefix,
    playoffSeeds: ev.playoffSeeds || [],
    placings: ev.placings || [],
    championId: ev.championId != null ? ev.championId : null,
    finalScore: ev.finalScore || "",
    judged: ev.judged || null,
    pool: Math.round((ev.key === "lcq" ? LCQ_POOL : POOL) * scale),
    prizes: Object.entries(ev.key === "lcq" ? LCQ_PRIZES : PRIZES).map(([p, v]) => ({ place: Number(p), money: Math.round(v * scale) })),
  }));
  return {
    season: data.season,
    holder: data.holder,
    invites: data.invites ? data.invites.invites : null,
    lcqField: data.invites ? data.invites.lcq : null,
    events: evs,
    me: myStatus(state, data),
    history: (data.history || []).slice(-8).reverse(),
  };
}

/** calendar entries for the game's calendar */
function calendar(state, data) {
  return (data.events || [])
    .filter((e) => e.stage !== "skipped")
    .map((e) => ({ id: e.id, name: e.name, startDate: e.startDate, endDate: e.endDate, stage: e.stage, page: "ewc.view" }));
}

/** a row for the board's "continental" list: the title is a bonus target */
function boardRow(state, data, fxName) {
  const ev = eventOf(data, "ewc");
  if (!ev || ev.stage === "skipped") return null;
  const st = myStatus(state, data) || {};
  const row = { name: fxName || ev.name, kind: "ewc", done: ev.stage === "done", place: null, qualified: null, target: 1, status: "later", bonus: true };
  // a bonus target: missing it is no failure, so it never shows as "missed"
  if (st.status === "done") Object.assign(row, { place: st.place, qualified: true, status: st.place === 1 ? "met" : "none" });
  else if (st.status === "in" || st.status === "invited") Object.assign(row, { qualified: true, status: "on" });
  else if (st.status === "eliminated") Object.assign(row, { qualified: true, status: "none" });
  else if (st.status === "lcq") row.status = "risk";
  else if (st.status === "out" || st.status === "lcq-out") Object.assign(row, { qualified: false, status: "none", done: ev.stage === "done" });
  return row;
}

module.exports = {
  TEXT,
  PRIZES,
  LCQ_PRIZES,
  POOL,
  LCQ_POOL,
  REGION_SLOTS,
  INVITES,
  LCQ_FIELD,
  newData,
  clubBusy,
  plan,
  clubs,
  invitations,
  progress,
  view,
  calendar,
  boardRow,
  myStatus,
  bestOf,
  daysBetween,
};
