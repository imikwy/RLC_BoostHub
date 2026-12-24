"use strict";

const M = require("./model");
const X = require("./texts");

/**
 * Personal staff (main process, player careers): the user's own coach, mental coach, physio, analyst and social media
 * manager.
 *
 * Everything goes through the shared career (ctx.career), so the other features see it:
 *   - wages: ctx.career.money from the wallet, every 7 days from the day he signed; two missed paydays and he leaves;
 *   - coach: the career's "training" modifier (the user's drills give more), sessions with team-mates (relations);
 *   - mental coach: the condition "mind" a little every day, the "morale" modifier takes part of every loss away;
 *   - physio: condition "fatigue" / "fitness" every day, injuries and illness shorter (league:startAbsence), and the
 *     wellbeing plugin's physio booking costs nothing (service "player-staff");
 *   - analyst: a report by mail before every series of the user's club, the "rating" modifier on match days (not in
 *     ranked), what he saw after the series;
 *   - every one of them has an opinion of the user (relation "staff:<id>" -> user): pay, praise, a hard word, a raise
 *     and results move it; it makes his work a little better or worse, and at the bottom he quits;
 *   - on their own they look after the user's team-mates (relations both ways: the chemistry wellbeing, squad cards
 *     and the bots read), and the personal coach and the club coach can clash (the user decides, both remember);
 *   - social media manager: hired, paid and talked to here like the others; creator-hub reads him (service
 *     "player-staff": member("social"), effect("social", "reach")) and does the posting on Y, YouTube and Twitch;
 *     what he posts is switched in Career → Socials. A manager hired in the Social Hub before 0.3.0 moves here once
 *     (adopt);
 *   - hires, departures and clashes go into the career memory (ctx.career.remember).
 * Messages keep keys (texts.js), so they show in the language the game has now.
 */
module.exports = function activate(ctx) {
  /** your own staff of a role (World plus → My world), when that plugin runs */
  const ownStaff = (role, taken) => {
    try {
      const w = ctx.services.get("world-plus");
      return w && typeof w.ownStaff === "function" ? w.ownStaff(role, taken).map((x) => x.name) : [];
    } catch (e) {
      return [];
    }
  };
  const log = ctx.log;
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({
      staff: {}, // role -> { id, role, name, tier, manner, wage, since, paid, unpaid }
      market: { date: null, list: {} }, // role -> candidates
      former: [], // who left: { id, role, name, tier, manner, wage, left, why, back }; on the list again, hireable from `back`
      feed: [], // { id, date, staffId, role, name, key, vars, read }
      talks: {}, // staffId -> { talk: date }
      focus: {}, // staffId -> the date his focus after a hard word ends
      pending: [], // clashes waiting for the user's answer: { id, staffId, date }
      reacted: [], // fixture ids the staff already talked about
      reported: [], // fixture ids the analyst already wrote about
      lastDay: null,
      seq: 0,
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
  /** what texts.js fills with: ctx.t (every language of the game), else "de"/"en" (tests that build ctx by hand) */
  const tl = () => (typeof ctx.t === "function" ? (o, v) => ctx.t(o, v) : lang());
  const on = (state) => !!state && Array.isArray(state.players) && !state.kickoff && ctx.career.isPlayer(state) && setting("enabled") !== false;
  const playerOf = (state, id) => (id == null ? null : (state.players || []).find((p) => p && p.id === id) || null);
  const userOf = (state) => playerOf(state, state.userPlayerId);
  const strength = () => (M.STRENGTH[setting("strength")] != null ? setting("strength") : "normal");
  const wageScale = () => (M.WAGE_SCALE[setting("wages")] != null ? setting("wages") : "normal");
  const roleName = (role) => X.ROLE[role] || { de: role, en: role };
  const staffKey = (p) => `staff:${p.id}`;
  const opinion = (state, p) => {
    const u = userOf(state);
    return u ? Number(ctx.career.score(staffKey(p), u.id)) || 0 : 0;
  };
  const focused = (state, d, p) => !!(d.focus[p.id] && d.focus[p.id] >= state.currentDate);
  const team = (state) => {
    const d = store.get(state);
    return M.ROLES.map((r) => d.staff[r]).filter(Boolean);
  };
  /** one effect of the user's staff member of `role` (0 when there is none) */
  function eff(state, role, which) {
    if (!on(state)) return 0;
    const d = store.get(state);
    const p = d.staff[role];
    if (!p) return 0;
    return M.effect(p, which, { strength: strength(), opinion: opinion(state, p), focused: focused(state, d, p) });
  }
  const mates = (state) => {
    const u = userOf(state);
    if (!u) return [];
    return (state.players || []).filter((p) => p && p.id !== u.id && p.teamId === u.teamId && u.teamId != null && u.teamId >= 0 && !p.retired);
  };
  const userSide = (state, f) => (f.homeId === state.userTeamId ? "home" : f.awayId === state.userTeamId ? "away" : null);
  const ownSeries = (f, state) => f && !f.rlcRanked && !f.rlcSixMans && !f.rlcRoadCup && !f.rlcTrial && !f.kickoff && userSide(state, f) != null;

  // ------------------------------------------------------------------ the feed

  function say(state, p, key, vars = {}, by = "them") {
    const d = store.get(state);
    d.seq = (Number(d.seq) || 0) + 1;
    d.feed.unshift({ id: d.seq, date: state.currentDate, staffId: p.id, role: p.role, name: p.name, key, vars, read: by === "me", by });
    if (d.feed.length > 80) d.feed.length = 80;
    if (by === "me") return;
    try {
      ctx.ui.push("feed", { name: p.name, role: p.role, key });
    } catch (e) {
      // the window is not there: it reads the feed when it opens
    }
  }
  const varsFor = (state, p, extra = {}) => {
    const u = userOf(state);
    return { user: u ? u.name : "", name: p.name, role: roleName(p.role), ...extra };
  };

  // ------------------------------------------------------------------ the market

  function refreshMarket(state, d, force) {
    if (!force && d.market.date && M.daysBetween(d.market.date, state.currentDate) < M.MARKET_DAYS) return;
    const u = userOf(state);
    const taken = team(state).map((p) => p.name).concat(former(d).map((p) => p.name));
    d.market = { date: state.currentDate, list: {} };
    for (const role of M.ROLES) {
      d.market.list[role] = M.market(role, `${state.currentDate}:${u ? u.id : 0}`, u ? u.wage : 0, wageScale(), taken, ownStaff(role, taken));
      taken.push(...d.market.list[role].map((c) => c.name)); // nobody twice, across the roles too
    }
  }

  // ------------------------------------------------------------------ the effects, through the shared career

  ctx.career.modify(
    "training",
    (player, gain) => {
      const state = ctx.game.state();
      if (!state || !player || player.id !== state.userPlayerId || !(Number(gain) > 0)) return gain;
      const x = eff(state, "coach", "training");
      return x ? gain * (1 + x) : gain;
    },
    "player-staff: personal coach"
  );

  ctx.career.modify(
    "morale",
    (player, delta) => {
      const state = ctx.game.state();
      if (!state || !player || player.id !== state.userPlayerId || !(Number(delta) < 0)) return delta;
      const x = eff(state, "mental", "soften");
      return x ? delta * (1 - x) : delta;
    },
    "player-staff: mental coach"
  );

  // the analyst on match days: the date it was worked out for, and whether the user's club plays then
  let matchDay = { date: null, on: false };
  ctx.career.modify(
    "rating",
    (player, state) => {
      const s = state || ctx.game.state();
      if (!s || !player || player.id !== s.userPlayerId) return 0;
      if (matchDay.date !== s.currentDate) {
        matchDay = { date: s.currentDate, on: (s.fixtures || []).some((f) => f && !f.played && f.date === s.currentDate && ownSeries(f, s)) };
      }
      return matchDay.on ? eff(s, "analyst", "rating") : 0;
    },
    "player-staff: analyst"
  );

  // physio: the user's injuries and illness are shorter (before the game writes dates and news)
  if (ctx.hooks.has("league:startAbsence")) {
    ctx.hooks.around("league:startAbsence", (next, state, rand, player, reason, days, ...rest) => {
      const cat = (reason && reason.cat) || "injury";
      const n = Number(days);
      if (!state || !player || player.id !== state.userPlayerId || !(cat === "injury" || cat === "illness") || !(n > 1)) return next(state, rand, player, reason, days, ...rest);
      const x = eff(state, "physio", "shorten");
      return next(state, rand, player, reason, x ? Math.max(1, n - Math.floor(n * x)) : n, ...rest);
    });
  }

  // ------------------------------------------------------------------ one day

  /** former staff, oldest save without the list included */
  const former = (d) => (Array.isArray(d.former) ? d.former : (d.former = []));

  /**
   * Saves from before 0.2.0 lost who left. The career memory still knows (hired / let go / left): rebuild the list
   * once from it, so they are back on the candidates, greyed until their day.
   */
  function restoreFormer(state, d) {
    if (d.formerRestored) return;
    d.formerRestored = true;
    const u = userOf(state);
    const hired = ctx.career.memory({ type: "player-staff.hired" });
    const gone = ctx.career.memory({ type: ["player-staff.fired", "player-staff.quit"] });
    const list = former(d);
    for (const e of gone) {
      const name = String(e.text || "").split(" (")[0].trim();
      const data = e.data || {};
      const role = data.role;
      if (!name || !M.ROLES.includes(role)) continue;
      if (list.some((x) => x.name === name) || team(state).some((x) => x.name === name)) continue;
      // hired again after leaving: not on the list
      if (hired.some((h) => String(h.date) > String(e.date) && String(h.text || "").includes(` hired ${name} as `))) continue;
      const h = hired.find((x) => String(x.text || "").includes(` hired ${name} as `));
      const tier = Number(data.tier) || (h && h.data && Number(h.data.tier)) || 1;
      const why = data.why === "unpaid" || data.why === "mood" ? data.why : "fired";
      const left = M.isDate(e.date) ? e.date : state.currentDate;
      list.push({
        id: `back-${role}-${name}`.replace(/[^a-z0-9-]/gi, ""),
        role,
        name,
        tier,
        manner: M.MANNERS[0],
        wage: (h && h.data && Number(h.data.wage)) || M.wageFor(tier, u ? u.wage : 0, wageScale()),
        left,
        why,
        back: M.addDays(left, M.REHIRE_DAYS[why]),
      });
    }
    d.former = list.slice(0, M.FORMER_MAX);
  }

  function leave(state, d, p, why) {
    const u = userOf(state);
    delete d.staff[p.role];
    // not gone: back on the candidates of the role, hireable again after a few days
    const back = M.addDays(state.currentDate, M.REHIRE_DAYS[why] || M.REHIRE_DAYS.fired);
    d.former = former(d).filter((x) => x.id !== p.id);
    d.former.unshift({ id: p.id, role: p.role, name: p.name, tier: p.tier, manner: p.manner, wage: p.wage, left: state.currentDate, why, back });
    d.former = d.former.slice(0, M.FORMER_MAX);
    // being let go hurts: taking them back later starts from a worse opinion
    if (why === "fired" && u) ctx.career.relate(staffKey(p), u.id, -25, "player-staff: let go");
    delete d.focus[p.id];
    d.pending = d.pending.filter((x) => x.staffId !== p.id);
    const l = tl();
    say(state, p, why === "fired" ? "fired" : why === "unpaid" ? "quit.unpaid" : "quit.mood", varsFor(state, p));
    if (why !== "fired") ctx.career.mail({ title: X.fill(X.MAIL.leftTitle, l, { name: p.name }), body: X.line(why === "unpaid" ? "quit.unpaid" : "quit.mood", l, varsFor(state, p)) }, state);
    ctx.career.remember({ type: `player-staff.${why === "fired" ? "fired" : "quit"}`, text: `${p.name} (${p.role}) ${why === "fired" ? "was let go by" : "left"} ${u ? u.name : "the user"}`, players: u ? [u.id] : [], data: { role: p.role, tier: p.tier, why } });
    log.info(`${p.role} ${p.name} left (${why})`);
  }

  function daily(state) {
    if (!on(state)) return;
    const u = userOf(state);
    if (!u) return;
    const d = store.get(state);
    if (d.lastDay === state.currentDate) return;
    d.lastDay = state.currentDate;
    refreshMarket(state, d, false);
    const rand = ctx.career.rand(`player-staff:${state.currentDate}`);
    for (const p of team(state)) {
      // payday every 7 days from the day he signed
      if (M.daysBetween(p.paid || p.since, state.currentDate) >= M.PAY_DAYS) {
        const paid = ctx.career.money(-p.wage, `Staff: ${p.name}`, state);
        const r = M.payday(paid, p.unpaid);
        p.paid = state.currentDate;
        p.unpaid = r.unpaid;
        ctx.career.relate(staffKey(p), u.id, r.opinion, paid ? "player-staff: paid" : "player-staff: not paid");
        if (r.quits) {
          leave(state, d, p, "unpaid");
          continue;
        }
        if (!paid) say(state, p, "unpaid", varsFor(state, p));
        // once a week, on his own: the team-mates, or a clash with the club coach
        if (setting("initiative") !== false) weekly(state, d, p, u, rand);
      }
      if (M.quits(opinion(state, p))) {
        leave(state, d, p, "mood");
        continue;
      }
    }
    // every day: body and head
    const nudge = {};
    const fat = eff(state, "physio", "fatigue");
    const fit = eff(state, "physio", "fitness");
    const mind = eff(state, "mental", "mind");
    if (fat) nudge.fatigue = -fat;
    if (fit) nudge.fitness = fit;
    if (mind) nudge.mind = mind;
    if (Object.keys(nudge).length) ctx.career.nudge(u, nudge, "player-staff: physio and mental coach");
    analystReport(state, d, u);
  }

  function weekly(state, d, p, u, rand) {
    const ms = mates(state).map((m) => ({ id: m.id, name: m.name, ...ctx.career.peekCondition(m) }));
    const act = M.weeklyInitiative(p.role, ms, rand);
    if (act) {
      const mate = playerOf(state, act.mate.id);
      if (mate) {
        if (Object.keys(act.nudge).length) ctx.career.nudge(mate, act.nudge, `player-staff: ${p.role} of ${u.name}`);
        ctx.career.relate(mate.id, u.id, act.bond, `player-staff: ${u.name}'s ${p.role} helped`);
        if (p.role === "coach") ctx.career.relate(u.id, mate.id, act.bond, "player-staff: session together");
        say(state, p, act.kind, varsFor(state, p, { mate: mate.name }));
      }
    }
    // the personal coach and the club coach
    if (p.role === "coach" && u.teamId != null && u.teamId >= 0 && !d.pending.some((x) => x.staffId === p.id)) {
      const chance = M.clashChance(ctx.career.score(`coach:${u.teamId}`, u.id), p.manner);
      if (rand() < chance) {
        d.seq = (Number(d.seq) || 0) + 1;
        d.pending.push({ id: d.seq, staffId: p.id, date: state.currentDate });
        say(state, p, "clash.ask", varsFor(state, p));
      }
    }
  }

  // ------------------------------------------------------------------ the analyst's report before a series

  const fmt1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const avg = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
  function lineup(state, teamId) {
    const lf = ctx.game.get("league", "lineupFor");
    const t = (state.teams || []).find((x) => x && x.id === teamId);
    let ids = [];
    try {
      ids = typeof lf === "function" && t ? lf(state, t) || [] : [];
    } catch (e) {
      ids = [];
    }
    if (!ids.length && t) ids = (state.players || []).filter((p) => p && p.teamId === teamId && !p.retired).map((p) => p.id);
    return ids.map((id) => playerOf(state, id)).filter(Boolean);
  }
  function analystReport(state, d, u) {
    const p = d.staff.analyst;
    if (!p) return;
    const next = (state.fixtures || [])
      .filter((f) => f && !f.played && ownSeries(f, state) && f.date >= state.currentDate && M.daysBetween(state.currentDate, f.date) <= 1)
      .sort((a, b) => (a.date < b.date ? -1 : 1))[0];
    if (!next || d.reported.includes(next.id)) return;
    d.reported.unshift(next.id);
    if (d.reported.length > 30) d.reported.length = 30;
    const l = tl();
    const oppId = next.homeId === state.userTeamId ? next.awayId : next.homeId;
    const opp = (state.teams || []).find((t) => t && t.id === oppId);
    const ours = lineup(state, state.userTeamId);
    const theirs = lineup(state, oppId);
    const rO = avg(ours.map((x) => Number(x.rating) || 0));
    const rT = avg(theirs.map((x) => Number(x.rating) || 0));
    const best = theirs.slice().sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0))[0];
    const lines = [
      X.fill(X.MAIL.reportIntro, l, { name: p.name, date: next.date, bo: Number(next.bestOf) || 1 }),
      "",
      X.fill(X.MAIL.strength, l, { ours: fmt1(rO), theirs: fmt1(rT) }),
      X.fill(rO - rT >= 3 ? X.MAIL.fav : rT - rO >= 3 ? X.MAIL.under : X.MAIL.even, l),
    ];
    if (best) lines.push(X.fill(X.MAIL.best, l, { who: best.name, r: Math.floor(Number(best.rating) || 0), g: Number(best.season && best.season.goals) || 0 }));
    const form = Number(u.form) || 0;
    lines.push("", X.fill(X.MAIL.you, l, { r: Math.floor(Number(u.rating) || 0), f: form > 0 ? `+${form}` : String(form), tip: X.fill(form >= 0 ? X.MAIL.tipGood : X.MAIL.tipLow, l) }));
    ctx.career.mail({ title: X.fill(X.MAIL.reportTitle, l, { opp: opp ? opp.name : "?" }), body: lines.join("\n") }, state);
  }

  // ------------------------------------------------------------------ after a series

  function afterMatch(state) {
    if (!on(state)) return;
    const u = userOf(state);
    if (!u) return;
    const d = store.get(state);
    const f = (state.fixtures || []).filter((x) => x && x.played && ownSeries(x, state) && !d.reacted.includes(x.id) && x.date === state.currentDate).pop();
    if (!f) return;
    d.reacted.unshift(f.id);
    if (d.reacted.length > 30) d.reacted.length = 30;
    const side = userSide(state, f);
    const mine = side === "home" ? Number(f.homeWins) || 0 : Number(f.awayWins) || 0;
    const theirs = side === "home" ? Number(f.awayWins) || 0 : Number(f.homeWins) || 0;
    const won = mine > theirs;
    const gm = side === "home" ? (Number(f.homeGoals) || 0) - (Number(f.awayGoals) || 0) : (Number(f.awayGoals) || 0) - (Number(f.homeGoals) || 0);
    const rand = ctx.career.rand(`player-staff:after:${f.id}`);
    for (const p of team(state)) {
      const r = M.afterSeries(p.role, won, gm);
      if (r.rel) ctx.career.relate(staffKey(p), u.id, r.rel, `player-staff: series ${won ? "won" : "lost"}`);
      // not everybody says something every time
      if (rand() < 0.55) say(state, p, r.key, varsFor(state, p));
    }
    // the mental coach after a defeat: a little extra for the head
    if (!won && d.staff.mental) ctx.career.nudge(u, { mind: Math.round(eff(state, "mental", "mind") * 3 * 10) / 10 }, "player-staff: mental coach after a defeat");
  }

  ctx.events.on("game:day-advanced", ({ state }) => safe("daily", () => daily(state)));
  ctx.events.on("game:match-finished", () => safe("after match", () => afterMatch(ctx.game.state())));

  // ------------------------------------------------------------------ the window

  function view(state) {
    const d = store.get(state);
    const u = userOf(state);
    restoreFormer(state, d);
    refreshMarket(state, d, false);
    const l = lang();
    /** what somebody brings, a candidate too: nobody hires without knowing it */
    const effectsOf = (p) => Object.fromEntries(Object.keys(M.EFFECT[p.role]).map((k) => [k, M.effect(p, k, { strength: strength(), opinion: opinion(state, p), focused: focused(state, d, p) })]));
    const person = (p) => ({
      ...p,
      opinion: opinion(state, p),
      focused: focused(state, d, p),
      talks: Object.fromEntries(Object.keys(M.TALKS).map((k) => [k, M.talkReady((d.talks[p.id] || {})[k], k, state.currentDate)])),
      effects: effectsOf(p),
    });
    // the social media manager's last post (creator-hub posts for him)
    let posts = null;
    if (d.staff.social) {
      try {
        const hub = ctx.services.get("creator-hub");
        const sm = hub && typeof hub.socialManager === "function" ? hub.socialManager(state) : null;
        posts = sm && Array.isArray(sm.log) ? sm.log.slice(0, 3) : null;
      } catch (e) {
        posts = null;
      }
    }
    const staff = {};
    for (const r of M.ROLES) staff[r] = d.staff[r] ? person(d.staff[r]) : null;
    return {
      lang: l,
      today: state.currentDate,
      wallet: Number(state.wallet && state.wallet.balance) || 0,
      wage: u ? Number(u.wage) || 0 : 0,
      weekly: team(state).reduce((a, p) => a + p.wage, 0),
      staff,
      market: Object.fromEntries(
        M.ROLES.map((r) => [
          r,
          former(d)
            .filter((x) => x.role === r)
            .map((x) => ({ ...x, former: true, ready: x.back <= state.currentDate, left: M.daysBetween(state.currentDate, x.back) }))
            .concat(d.market.list[r] || [])
            .map((x) => ({ ...x, effects: effectsOf(x) })),
        ])
      ),
      marketDate: d.market.date,
      marketNext: d.market.date ? M.addDays(d.market.date, M.MARKET_DAYS) : null,
      feed: d.feed.map((x) => ({ ...x, text: X.line(x.key, tl(), { ...x.vars, role: roleName(x.role) }) })),
      pending: d.pending.map((x) => ({ ...x, name: (team(state).find((p) => p.id === x.staffId) || {}).name || "" })),
      mates: mates(state).map((m) => ({ id: m.id, name: m.name })),
      posts,
      socials: !!safe("creator-hub", () => ctx.services.get("creator-hub"), null),
    };
  }

  const current = () => {
    const s = ctx.game.state();
    if (!on(s)) throw new Error("player-only");
    return s;
  };
  const saved = (r) => {
    try {
      ctx.game.save();
    } catch (e) {
      // the game saves at its next step anyway
    }
    return r;
  };

  ctx.actions.register("view", () => view(current()));

  ctx.actions.register("hire", (q) => {
    const state = current();
    const d = store.get(state);
    const u = userOf(state);
    const role = q && q.role;
    restoreFormer(state, d);
    const id = q && q.id;
    const back = former(d).find((c) => c && c.role === role && c.id === id);
    const cand = back || ((d.market.list || {})[role] || []).find((c) => c && c.id === id);
    if (!cand || !u) return { ok: false, error: "gone" };
    if (back && back.back > state.currentDate) return { ok: false, error: "cooldown", left: M.daysBetween(state.currentDate, back.back) };
    const old = d.staff[role];
    const cost = M.signFee(cand) + (old ? M.severance(old) : 0);
    if (!ctx.career.money(-cost, `Staff: ${cand.name} signs`, state)) return { ok: false, error: "money", cost };
    if (old) leave(state, d, old, "fired");
    const p = { id: cand.id, role, name: cand.name, tier: cand.tier, manner: cand.manner, wage: cand.wage, since: state.currentDate, paid: state.currentDate, unpaid: 0 };
    d.staff[role] = p;
    d.market.list[role] = (d.market.list[role] || []).filter((c) => c.id !== cand.id);
    d.former = former(d).filter((c) => c.id !== cand.id);
    ctx.career.relate(staffKey(p), u.id, 10, "player-staff: hired");
    say(state, p, "hired", varsFor(state, p));
    ctx.career.remember({ type: "player-staff.hired", text: `${u.name} hired ${p.name} as ${p.role}`, players: [u.id], data: { role, tier: p.tier, wage: p.wage } });
    log.info(`hired ${role} ${p.name} (tier ${p.tier}, ${p.wage} a week)`);
    return saved({ ok: true, cost });
  });

  ctx.actions.register("fire", (q) => {
    const state = current();
    const d = store.get(state);
    const p = d.staff[q && q.role];
    if (!p) return { ok: false };
    const cost = M.severance(p);
    if (!ctx.career.money(-cost, `Staff: ${p.name} leaves`, state)) return { ok: false, error: "money", cost };
    leave(state, d, p, "fired");
    return saved({ ok: true, cost });
  });

  ctx.actions.register("talk", (q) => talk(current(), q));

  /** a talk with one of them (the Staff page and the chat in the △ panel): the user's line, then their answer */
  function talk(state, q) {
    const d = store.get(state);
    const u = userOf(state);
    const p = d.staff[q && q.role];
    const talk = q && q.talk;
    const t = M.TALKS[talk];
    if (!p || !t || !u) return { ok: false };
    const rec = (d.talks[p.id] = d.talks[p.id] || {});
    const ready = M.talkReady(rec[talk], talk, state.currentDate);
    if (!ready.ok) return { ok: false, error: "cooldown", left: ready.left };
    let reply = null;
    if (talk === "advice") {
      const next = (state.fixtures || []).filter((f) => f && !f.played && ownSeries(f, state) && f.date >= state.currentDate).map((f) => M.daysBetween(state.currentDate, f.date)).sort((a, b) => a - b)[0];
      reply = M.adviceFor(p.role, ctx.career.peekCondition(u), next == null ? null : next, Number(u.form) || 0);
    } else if (talk === "praise") reply = { key: "praise", vars: {} };
    else if (talk === "push") {
      const focus = M.pushFocuses(opinion(state, p));
      if (focus) d.focus[p.id] = M.addDays(state.currentDate, M.PUSH_FOCUS_DAYS);
      reply = { key: focus ? "push.focus" : "push.hurt", vars: {} };
    } else if (talk === "raise") {
      p.wage = Math.round((p.wage * (1 + t.raise)) / 50) * 50;
      reply = { key: "raise", vars: {} };
    } else if (talk === "work") {
      if (!M.workWith(p.role, p.tier)) return { ok: false, error: "role" };
      const mate = playerOf(state, Number(q.mate));
      if (!mate || !mates(state).some((m) => m.id === mate.id)) return { ok: false, error: "mate" };
      const cost = Math.round(p.wage * t.cost);
      if (!ctx.career.money(-cost, `Staff: ${p.name} works with ${mate.name}`, state)) return { ok: false, error: "money", cost };
      const w = M.workWith(p.role, p.tier);
      if (Object.keys(w.nudge).length) ctx.career.nudge(mate, w.nudge, `player-staff: ${u.name}'s ${p.role}`);
      if (w.morale) ctx.career.morale(mate, w.morale);
      ctx.career.relate(mate.id, u.id, w.bond, `player-staff: ${u.name} sent their ${p.role}`);
      ctx.career.relate(u.id, mate.id, Math.ceil(w.bond / 2), "player-staff: working together");
      reply = { key: "work", vars: { mate: mate.name } };
    }
    rec[talk] = state.currentDate;
    ctx.career.relate(staffKey(p), u.id, t.rel, `player-staff: ${talk}`);
    say(state, p, `me.${talk}`, varsFor(state, p, reply.vars), "me");
    say(state, p, reply.key, varsFor(state, p, reply.vars));
    for (const x of store.get(state).feed) if (x.staffId === p.id) x.read = true;
    return saved({ ok: true, text: X.line(reply.key, tl(), varsFor(state, p, reply.vars)) });
  }

  ctx.actions.register("decide", (q) => decide(current(), q));

  /** the clash of the two coaches: the user sides with one */
  function decide(state, q) {
    const d = store.get(state);
    const u = userOf(state);
    const c = d.pending.find((x) => x.id === Number(q && q.id));
    const side = q && q.side;
    if (!c || !u || !M.CLASH[side]) return { ok: false };
    d.pending = d.pending.filter((x) => x !== c);
    const p = team(state).find((x) => x.id === c.staffId);
    const r = M.CLASH[side];
    if (u.teamId != null && u.teamId >= 0) ctx.career.relate(`coach:${u.teamId}`, u.id, r.club, `player-staff: the coach's plan ${side === "club" ? "first" : "passed over"}`);
    if (p) {
      ctx.career.relate(staffKey(p), u.id, r.own, `player-staff: ${side === "own" ? "backed" : "held back"}`);
      say(state, p, side === "club" ? "me.club" : "me.own", varsFor(state, p), "me");
      say(state, p, side === "club" ? "clash.club" : "clash.own", varsFor(state, p));
    }
    ctx.career.remember({ type: "player-staff.clash", text: `${u.name} sided with ${side === "club" ? "the club coach" : "his personal coach"}`, players: [u.id], teams: [u.teamId], data: { side } });
    return saved({ ok: true });
  }

  // ------------------------------------------------------------------ the chat (the △ panel's Messages)

  const TALK_LABEL = {
    advice: { de: "Um Rat fragen", en: "Ask for advice" },
    praise: { de: "Loben", en: "Praise" },
    push: { de: "Klare Worte", en: "A hard word" },
    raise: { de: "Gehaltserhöhung (+10 %)", en: "Pay rise (+10 %)" },
    work: { de: "Mit {mate} arbeiten", en: "Work with {mate}" },
    club: { de: "Clubplan zuerst", en: "The club's plan first" },
    own: { de: "Bei deinem Plan bleiben", en: "Stick with your plan" },
  };
  /** one staff member's chat: who, every line of both sides (oldest first), what the user can write now */
  function chat(state, role) {
    const d = store.get(state);
    const u = userOf(state);
    const p = d.staff[role];
    if (!p || !u) return { ok: false, error: "gone" };
    const l = tl();
    const pick = (o) => X.fill(o, l);
    const messages = d.feed
      .filter((x) => x.staffId === p.id)
      .slice()
      .reverse()
      .map((x) => ({ id: x.id, date: x.date, by: x.by === "me" ? "me" : "them", text: X.line(x.key, l, { ...x.vars, role: roleName(x.role) }) }));
    const unread = d.feed.filter((x) => x.staffId === p.id && !x.read).length;
    const presets = [];
    for (const c of d.pending.filter((x) => x.staffId === p.id)) {
      presets.push({ key: "club", id: c.id, label: pick(TALK_LABEL.club), text: X.line("me.club", l, {}), hint: pick({ de: "Dein Clubtrainer mag das", en: "Your club coach likes it" }), kind: "" });
      presets.push({ key: "own", id: c.id, label: pick(TALK_LABEL.own), text: X.line("me.own", l, {}), hint: pick({ de: "Dein Coach mag das", en: "Your coach likes it" }), kind: "gold" });
    }
    const rec = d.talks[p.id] || {};
    const days = (n) => X.fill(n === 1 ? { de: "wieder in {n} Tag", en: "again in {n} day" } : { de: "wieder in {n} Tagen", en: "again in {n} days" }, l, { n });
    for (const k of ["advice", "praise", "push", "raise"]) {
      const r = M.talkReady(rec[k], k, state.currentDate);
      const hint = !r.ok
        ? days(r.left)
        : k === "push"
            ? pick(M.pushFocuses(opinion(state, p)) ? { de: "Mag dich genug: zieht an", en: "Likes you enough: steps up" } : { de: "Mag dich zu wenig: gekränkt", en: "Not fond enough of you: hurt" })
            : "";
      const raised = Math.round((p.wage * (1 + M.TALKS.raise.raise)) / 50) * 50;
      presets.push({ key: k, label: pick(TALK_LABEL[k]), text: X.line(`me.${k}`, l, {}), hint, disabled: !r.ok, kind: "", ...(k === "raise" && r.ok ? { wage: raised } : {}) });
    }
    const w = M.talkReady(rec.work, "work", state.currentDate);
    for (const m of M.workWith(p.role, p.tier) ? mates(state).slice(0, 4) : []) {
      presets.push({ key: "work", mate: m.id, label: X.fill(TALK_LABEL.work, l, { mate: m.name }), text: X.line("me.work", l, { mate: m.name }), hint: w.ok ? "" : days(w.left), cost: w.ok ? Math.round(p.wage * M.TALKS.work.cost) : null, disabled: !w.ok, kind: "" });
    }
    return {
      ok: true,
      person: { role, name: p.name, roleName: pick(roleName(role)), tier: p.tier, manner: p.manner, opinion: opinion(state, p), wage: p.wage, since: p.since },
      messages,
      unread,
      presets,
    };
  }
  /** the user writes one of the presets in the chat */
  function chatSay(state, q) {
    const key = q && q.key;
    if (key === "club" || key === "own") {
      const r = decide(state, { id: q.id, side: key });
      return r && r.ok ? { ok: true, chat: chat(state, q.role) } : r;
    }
    const r = talk(state, { role: q && q.role, talk: key, mate: q && q.mate });
    return r && r.ok ? { ok: true, chat: chat(state, q.role) } : r;
  }
  function chatRead(state, role) {
    const d = store.get(state);
    const p = d.staff[role];
    if (p) for (const x of d.feed) if (x.staffId === p.id) x.read = true;
    return { ok: true };
  }

  ctx.actions.register("seen", () => {
    const state = current();
    for (const x of store.get(state).feed) x.read = true;
    return true;
  });

  // what the window draws at once: visible, unread messages, open decisions
  ctx.ui.snapshot((state) => {
    if (!on(state)) return null;
    const d = store.get(state);
    return {
      unread: d.feed.filter((x) => !x.read).length,
      pending: d.pending.length,
      count: team(state).length,
      // who works for the user (the △ panel lists them under Messages)
      people: team(state).map((p) => {
        const last = d.feed.find((x) => x.staffId === p.id);
        const text = last ? X.line(last.key, tl(), { ...last.vars, role: roleName(last.role) }) : null;
        return { role: p.role, name: p.name, unread: d.feed.filter((x) => !x.read && x.staffId === p.id).length, last: text ? (last.by === "me" ? X.fill({ de: "Du: {text}", en: "You: {text}" }, tl(), { text }) : text) : null };
      }),
    };
  });

  function adopt(state, q) {
    if (!on(state) || !M.ROLES.includes(q.role) || !q.name) return false;
    const d = store.get(state);
    const u = userOf(state);
    if (!u || d.staff[q.role]) return false;
    const tier = M.clamp(Math.floor(Number(q.tier) || 1), 1, 3);
    const rand = M.rng(`adopt:${q.role}:${q.name}`);
    const p = {
      id: `${q.role}-own-${q.name}`.replace(/[^a-z0-9-]/gi, ""),
      role: q.role,
      name: String(q.name),
      tier,
      manner: M.MANNERS[Math.floor(rand() * M.MANNERS.length) % M.MANNERS.length],
      wage: M.wageFor(tier, u.wage, wageScale()),
      since: M.isDate(q.since) ? q.since : state.currentDate,
      paid: state.currentDate,
      unpaid: 0,
    };
    d.staff[q.role] = p;
    ctx.career.relate(staffKey(p), u.id, 10, "player-staff: joined the staff");
    ctx.career.remember({ type: "player-staff.hired", text: `${u.name} hired ${p.name} as ${p.role}`, players: [u.id], data: { role: p.role, tier, wage: p.wage, moved: true } });
    log.info(`${p.role} ${p.name} moved to the staff (tier ${tier}, ${p.wage} a week)`);
    return true;
  }

  // other features: does the user's own staff cover this (the wellbeing plugin's bookings)
  ctx.services.provide("player-staff", {
    version: 1,
    /** the user's staff member of a role ({ name, tier, role, wage, since }) or null */
    member: (role, state) => safe("member", () => {
      const s = state || ctx.game.state();
      if (!on(s)) return null;
      const p = store.get(s).staff[role];
      return p ? { name: p.name, tier: p.tier, role: p.role, wage: p.wage, since: p.since } : null;
    }, null),
    /** one effect of the user's staff member of a role, with the strength setting and his opinion (0 when none):
     *  effect("social", "reach") is the share the channels grow faster */
    effect: (role, which, state) => safe("effect", () => eff(state || ctx.game.state(), role, which), 0),
    /**
     * Take over someone who already works for the user under another plugin (the social media manager of the Social
     * Hub before 0.3.0): { role, name, tier, since }. He keeps his name, tier and start; the wage is this plugin's.
     * false when the plugin is off, the role is taken or unknown.
     */
    adopt: (q, state) => safe("adopt", () => adopt(state || ctx.game.state(), q || {}), false),
    /** the chat with one of them for the △ panel: { ok, person, messages, unread, presets } */
    chat: (role, state) => safe("chat", () => (on(state || ctx.game.state()) ? chat(state || ctx.game.state(), role) : { ok: false, error: "off" }), { ok: false, error: "error" }),
    /** the user writes a preset ({ role, key, mate?, id? }): { ok, chat } or { ok: false, error, left?, cost? } */
    say: (q, state) => safe("say", () => (on(state || ctx.game.state()) ? chatSay(state || ctx.game.state(), q) : { ok: false, error: "off" }), { ok: false, error: "error" }),
    /** the chat was seen */
    read: (role, state) => safe("read", () => chatRead(state || ctx.game.state(), role), { ok: false }),
    /** wellbeing's booking keys his own staff does for free: "physio" (physio), "psych" (mental coach) */
    covers: (key, state) => safe("covers", () => {
      const s = state || ctx.game.state();
      if (!on(s)) return false;
      const st = store.get(s).staff;
      return (key === "physio" && !!st.physio) || (key === "psych" && !!st.mental);
    }, false),
  });

  log.info("ready");
  return {};
};
