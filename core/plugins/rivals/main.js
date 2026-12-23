"use strict";

const L = require("./logic");

/**
 * Rivals & challenges (main process, player career).
 *
 *  - Rivalries come from the shared relations (ctx.career.score, both ways): -40 both ways = rival, -70 = nemesis,
 *    over when both are above -20 for a week. Only this plugin declares them: timeline rival:start / rival:nemesis /
 *    rival:end, a mail, a Y post, a notification, the event "rivals:rivalry".
 *  - Official matches against a rival's team: pressure on the match day, a clear lift after a win, a harder hit after a
 *    loss (ctx.career.nudge), head-to-head kept per pro. A rival may rub in the user's losses on Y.
 *  - 1v1 challenges (service "rivals"): the user challenges a pro, or a pro challenges the user; the pro answers the
 *    next day by personality, relation, rating gap and fame; accepted = a showmatch on the next free day, played by
 *    the user in Rocket League (a 1v1 series against the pro's bot, see "the showmatch in Rocket League") or
 *    simulated with the game's own match model (league simModel / simCars / poisson). Showmatches never touch
 *    standings or season stats (a live one has its own fixture only while it is played). Results, declines and the user's reaction change mind, fans, relations, followers.
 *  - Nothing is posted on Y directly: the service "y-posts" (y-social) writes the posts; without it a plain post goes
 *    through ctx.career.post.
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({
      rivals: {}, // pid -> { level, since, nemesisSince, calm, why }
      ended: [], // [{ pid, name, level, since, until, reason }]
      ch: [], // challenges, newest first
      seq: 0,
      meet: {}, // pid -> { w, l, sw, sl, finalLost, ids: [], last }
      seen: {}, // fixture id -> date (official series already looked at)
      floor: null, // series before this date are old news
      pressure: {}, // fixture id -> 1 (the match-day pressure was felt)
      jabs: {}, // pid -> date of the last jab after a loss
      queue: [], // [{ pid, why, date }] pros who may challenge the user soon
      npcLast: null, // the day of the last NPC challenge
      lastDay: null,
      migrated: false,
      notes: [], // for the window: [{ id, kind, date, ... }]
      noteSeq: 0,
    }),
  });

  const MAX_CLOSED = 24;
  const MAX_MEET_IDS = 40;

  // ------------------------------------------------------------------ game access

  const league = (name) => {
    const f = ctx.game.get("league", name);
    return typeof f === "function" ? f : null;
  };
  const setting = (key, state) => {
    try {
      return ctx.settings.get(key, state);
    } catch (e) {
      return undefined;
    }
  };
  const safe = (what, run, fallback) => {
    try {
      return run();
    } catch (e) {
      ctx.log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const isOurs = (state) =>
    !!state && Array.isArray(state.players) && state.userPlayerId != null && L.isDate(state.currentDate) && ctx.game.runsFor(state) && ctx.career.isPlayer(state);
  const player = (state, id) => (id == null ? null : (state.players || []).find((p) => p && p.id === id) || null);
  const team = (state, id) => (id == null ? null : (state.teams || []).find((t) => t && t.id === id) || null);
  const user = (state) => player(state, state.userPlayerId);
  /** what a thinks of b, read only */
  const score = (a, b) => (typeof ctx.career.score === "function" ? Number(ctx.career.score(a, b)) || 0 : ctx.career.relation(a, b).score);
  const strength = (state) => L.strengthOf(setting("strength", state));
  const rivalriesOn = (state) => setting("rivalries", state) !== false;

  function handle(name) {
    const h = league("handleFor");
    if (h) return h(name);
    const s = String(name || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    return (s || "player").slice(0, 15);
  }
  const at = (p) => (p ? "@" + handle(p.name) : "");

  const lang = () => {
    try {
      return ctx.game.language() === "de" ? "de" : "en";
    } catch (e) {
      return "en";
    }
  };
  // texts in the game's language (ctx.t: other languages by the English text); by hand in tests without ctx.t
  const tx = (o, vars) =>
    typeof ctx.t === "function" ? ctx.t(o, vars) : String(o[lang()] || o.en).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));

  // ------------------------------------------------------------------ our data

  function data(state) {
    const d = store.get(state);
    for (const k of ["rivals", "meet", "seen", "pressure", "jabs"]) if (!d[k] || typeof d[k] !== "object" || Array.isArray(d[k])) d[k] = {};
    for (const k of ["ended", "ch", "queue", "notes"]) if (!Array.isArray(d[k])) d[k] = [];
    return d;
  }

  const OPEN = new Set(["pending", "accepted", "scheduled"]);
  const isOpen = (c) => !!c && OPEN.has(c.status);
  const findCh = (d, id) => d.ch.find((c) => c && c.id === String(id)) || null;
  const otherOf = (c, uid) => (c.from === uid ? c.to : c.from);

  function trimCh(d) {
    const open = d.ch.filter(isOpen);
    const closed = d.ch.filter((c) => !isOpen(c)).slice(0, MAX_CLOSED);
    d.ch = [...open, ...closed].sort((a, b) => Number(String(b.id).slice(2)) - Number(String(a.id).slice(2)));
  }

  function note(state, d, kind, extra) {
    const n = { id: ++d.noteSeq, kind, date: state.currentDate, ...(extra || {}) };
    d.notes.push(n);
    if (d.notes.length > 10) d.notes.splice(0, d.notes.length - 10);
    if (setting("notify", state) !== false) ctx.ui.push("note", n);
    return n;
  }

  // ------------------------------------------------------------------ posting on Y (through y-social)

  const MEDIA = { name: "RL Insider", handle: "rlinsider", followers: 184000 };

  /**
   * A post on Y. o: { author: player id | "media", kind, vars, tone?, replyTo?, mention? }.
   * The service "y-posts" writes it in its voice; without it (or when it cannot) a plain line of ours is posted.
   * Returns the post id or null.
   */
  function ypost(state, o) {
    const svc = o.author === "media" ? null : ctx.services.get("y-posts");
    if (svc && typeof svc.post === "function") {
      try {
        const id = svc.post(svcArgs(state, o));
        if (id != null && id !== false) return id;
      } catch (e) {
        ctx.log.warn(`y-posts ${o.kind} failed: ${e && e.message}`);
      }
    }
    return safe("plain post", () => plainPost(state, o), null);
  }

  /** our kinds in the words of y-social's "y-posts" service; the rest goes with our own line as text */
  const SVC_KIND = {
    challenge: "challenge",
    user_challenge: "challenge",
    challenge_accept: "accept",
    challenge_decline: "decline",
    challenge_snub: "decline",
    showmatch_won: "played",
    showmatch_won_warm: "played",
    showmatch_lost: "played",
    showmatch_lost_salty: "played",
    rival_jab: "jab",
  };
  function svcArgs(state, o) {
    const c = o.ch || null;
    const vars = { tone: o.tone, rivalsKind: o.kind };
    if (c) {
      Object.assign(vars, { id: c.id, from: c.from, to: c.to });
      if (c.postId != null) vars.postId = c.postId;
      if (c.result) Object.assign(vars, { score: c.result.score, winner: c.result.winner });
    }
    const kind = SVC_KIND[o.kind] || o.kind;
    if (!SVC_KIND[o.kind]) {
      const rand = ctx.career.rand(`rivals:post:${o.kind}:${state.currentDate}:${c ? c.id : ""}`);
      vars.text = L.line(o.kind, o.vars || {}, rand);
    }
    const out = { author: o.author, kind, vars };
    if (o.replyTo != null) out.replyTo = o.replyTo;
    if (o.mention != null) out.mention = !!o.mention;
    return out;
  }

  function plainPost(state, o) {
    const u = user(state);
    const rand = ctx.career.rand(`rivals:post:${o.kind}:${state.currentDate}:${(state.social && state.social.posts && state.social.posts.length) || 0}`);
    const text = L.line(o.kind, o.vars || {}, rand);
    if (!text) return null;
    const aim = u && o.author !== u.id ? { targetId: u.id, tone: o.mention ? "callout" : "respect", mention: !!o.mention, seen: o.mention ? false : undefined } : {};
    let item;
    if (o.author === "media") item = { kind: "fan", authorId: -1, viewer: true, name: MEDIA.name, handle: MEDIA.handle, club: "", followers: MEDIA.followers, verified: true, text, ...aim };
    else {
      const p = player(state, o.author);
      if (!p) return null;
      const t = team(state, p.teamId);
      item = {
        kind: "player",
        authorId: p.id,
        name: p.name,
        handle: handle(p.name),
        club: t ? t.name : "Free agent",
        followers: p.followers || 0,
        verified: (p.followers || 0) >= 50000,
        text,
        ...(u && p.id === u.id ? { mine: true } : aim),
      };
    }
    if (o.replyTo != null) item.replyTo = o.replyTo;
    if (!ctx.career.post(item, state)) return null;
    const first = state.social && state.social.posts && state.social.posts[0];
    return first && first.text === text ? first.id : null;
  }

  // ------------------------------------------------------------------ fixtures and meetings

  /** the sides of a played series: { mine: "home"|"away", opp: [ids], won, final } or null when the user's side is not in it */
  function sidesOf(state, f) {
    const uid = state.userPlayerId;
    const ids = { home: new Set(), away: new Set() };
    for (const g of f.games || []) {
      for (const [side, lines] of [["home", g && g.homeLines], ["away", g && g.awayLines]]) for (const l of lines || []) if (l && l.id != null) ids[side].add(l.id);
    }
    let mine = ids.home.has(uid) ? "home" : ids.away.has(uid) ? "away" : null;
    if (!mine && f.duelId == null) mine = f.homeId === state.userTeamId ? "home" : f.awayId === state.userTeamId ? "away" : null;
    if (!mine) return null;
    const other = mine === "home" ? "away" : "home";
    let opp = [...ids[other]];
    if (!opp.length) {
      const t = team(state, other === "home" ? f.homeId : f.awayId);
      opp = t ? (t.playerIds || []).slice() : [];
    }
    const hw = Number(f.homeWins) || 0;
    const aw = Number(f.awayWins) || 0;
    if (hw === aw) return null;
    const won = mine === "home" ? hw > aw : aw > hw;
    const stage = String(f.stage || "");
    return { mine, opp, won, final: stage === "final" || stage === "grand-final", score: mine === "home" ? `${hw}-${aw}` : `${aw}-${hw}` };
  }

  function meetOf(d, pid) {
    const m = (d.meet[pid] = d.meet[pid] || { w: 0, l: 0, sw: 0, sl: 0, finalLost: 0, ids: [], last: null });
    if (!Array.isArray(m.ids)) m.ids = [];
    return m;
  }

  function countMeeting(state, d, pid, f, s) {
    const m = meetOf(d, pid);
    if (m.ids.includes(f.id)) return false;
    m.ids.push(f.id);
    if (m.ids.length > MAX_MEET_IDS) m.ids.splice(0, m.ids.length - MAX_MEET_IDS);
    if (s.won) m.w++;
    else {
      m.l++;
      if (s.final) m.finalLost = (m.finalLost || 0) + 1;
    }
    if (!m.last || String(f.date) >= String(m.last.date)) m.last = { date: f.date, kind: "series", won: s.won, score: s.score, eventId: f.eventId == null ? null : f.eventId, final: s.final };
    return true;
  }

  /** the meetings with one pro in the fixtures the save still has (when his rivalry starts) */
  function backfill(state, d, pid) {
    for (const f of state.fixtures || []) {
      if (!f || !f.played || f.kickoff || f.rlcShow) continue;
      const s = sidesOf(state, f);
      if (s && s.opp.includes(pid)) countMeeting(state, d, pid, f, s);
    }
  }

  /** an unplayed fixture of the user's side on a day (club series, or a duel the user entered) */
  function userFixturesOn(state, date) {
    return (state.fixtures || []).filter((f) => {
      if (!f || f.date !== date) return false;
      if (f.duelId != null) {
        const h = team(state, f.homeId);
        const a = team(state, f.awayId);
        return !!((h && h.entry) || (a && a.entry));
      }
      return f.homeId === state.userTeamId || f.awayId === state.userTeamId;
    });
  }
  const matchDay = (state, date) => userFixturesOn(state, date).length > 0;

  /** the pros on the other side of a fixture the user's side will play */
  function opponentsOf(state, f) {
    let side = null;
    if (f.duelId != null) {
      const h = team(state, f.homeId);
      side = h && h.entry ? f.awayId : f.homeId;
    } else side = f.homeId === state.userTeamId ? f.awayId : f.homeId;
    const t = team(state, side);
    if (!t) return [];
    const lu = league("lineupFor");
    let ids = null;
    try {
      ids = lu ? lu(state, t, f) : null;
    } catch (e) {
      ids = null;
    }
    return (Array.isArray(ids) && ids.length ? ids : t.playerIds || []).slice();
  }

  // ------------------------------------------------------------------ rivalries

  function reasons(state, d, pid) {
    const u = user(state);
    const notes = [];
    for (const r of ctx.career.relations({ from: u.id, to: pid })) if (r.to === String(pid)) notes.push(...(r.why || []));
    for (const r of ctx.career.relations({ from: pid, to: u.id })) if (r.to === String(u.id)) notes.push(...(r.why || []));
    const tl = ctx.career.memory({ type: "y:feud", player: pid, limit: 3 });
    return L.reasonsOf(notes, d.meet[pid] || null, tl);
  }

  /** look at one pair and start, raise, lower or mark a rivalry as calming */
  function check(state, d, pid) {
    const u = user(state);
    if (!u || pid == null || pid === u.id || !rivalriesOn(state)) return;
    const p = player(state, pid);
    if (!p) return;
    const a = score(u.id, pid);
    const b = score(pid, u.id);
    const rec = d.rivals[pid];
    const cur = rec ? rec.level : null;
    if (p.retired) {
      if (rec) end(state, d, p, "retired");
      return;
    }
    const lvl = L.levelFor(a, b, cur);
    if (!rec) {
      if (lvl) start(state, d, u, p, lvl, a, b);
      return;
    }
    if (lvl === "nemesis" && cur !== "nemesis") {
      rec.level = "nemesis";
      rec.nemesisSince = state.currentDate;
      rec.why = reasons(state, d, pid);
      ctx.career.remember({ type: "rival:nemesis", text: `${u.name} vs ${p.name}: nemesis`, players: [u.id, p.id], teams: [u.teamId, p.teamId].filter((x) => x != null), data: { pid: p.id, a, b, why: rec.why } });
      ypost(state, { author: "media", kind: "rival_nemesis", vars: { target: at(u), author: at(p) } });
      note(state, d, "nemesis", { pid: p.id, name: p.name });
      ctx.events.emit("rivals:rivalry", { pid: p.id, level: "nemesis" });
    } else if (lvl === "rival" && cur === "nemesis") {
      rec.level = "rival";
      ctx.events.emit("rivals:rivalry", { pid: p.id, level: "rival" });
    }
    if (L.healed(a, b)) rec.calm = rec.calm || state.currentDate;
    else rec.calm = null;
  }

  function start(state, d, u, p, level, a, b) {
    backfill(state, d, p.id);
    const why = reasons(state, d, p.id);
    d.rivals[p.id] = { level, since: state.currentDate, nemesisSince: level === "nemesis" ? state.currentDate : null, calm: null, why };
    const teams = [u.teamId, p.teamId].filter((x) => x != null);
    ctx.career.remember({ type: "rival:start", text: `${u.name} vs ${p.name}: rivals`, players: [u.id, p.id], teams, data: { pid: p.id, level, a, b, why } });
    if (level === "nemesis") ctx.career.remember({ type: "rival:nemesis", text: `${u.name} vs ${p.name}: nemesis`, players: [u.id, p.id], teams, data: { pid: p.id, a, b, why } });
    const t = team(state, p.teamId);
    ctx.career.mail(
      {
        title: tx(level === "nemesis" ? { de: "Erzfeind: {name}", en: "Nemesis: {name}" } : { de: "Neue Rivalität: {name}", en: "New rivalry: {name}" }, { name: p.name }),
        body: tx(
          {
            de: "Zwischen dir und {name}{club} ist es persönlich geworden. Spiele gegen sein Team setzen dich jetzt unter Druck: ein Sieg gibt dir mehr Auftrieb, eine Niederlage trifft härter. Er kann dich zum 1v1 herausfordern, und du ihn. Alles unter Karriere → Rivalen.",
            en: "Things have turned personal between you and {name}{club}. Matches against his team now come with pressure: a win lifts you more, a loss hits harder. He may challenge you to a 1v1, and you him. Everything under Career → Rivals.",
          },
          { name: p.name, club: t ? ` (${t.name})` : "" }
        ),
      },
      state
    );
    ypost(state, { author: "media", kind: level === "nemesis" ? "rival_nemesis" : "rival_start", vars: { target: at(u), author: at(p) } });
    note(state, d, level === "nemesis" ? "nemesis" : "rival", { pid: p.id, name: p.name });
    ctx.events.emit("rivals:rivalry", { pid: p.id, level });
    ctx.log.info(`rivalry with ${p.name} (${level}, ${a}/${b})`);
  }

  function end(state, d, p, reason) {
    const rec = d.rivals[p.id];
    if (!rec) return;
    delete d.rivals[p.id];
    const u = user(state);
    d.ended.unshift({ pid: p.id, name: p.name, level: rec.level, since: rec.since, until: state.currentDate, reason });
    if (d.ended.length > 8) d.ended.length = 8;
    ctx.career.remember({ type: "rival:end", text: `${u ? u.name : "?"} vs ${p.name}: rivalry over`, players: u ? [u.id, p.id] : [p.id], data: { pid: p.id, level: rec.level, since: rec.since, reason } });
    if (reason !== "retired") {
      ctx.career.mail(
        {
          title: tx({ de: "Rivalität beendet: {name}", en: "Rivalry over: {name}" }, { name: p.name }),
          body: tx(
            {
              de: "Du und {name} habt euch seit einer Woche nichts mehr vorzuwerfen. Die Rivalität ist vorbei, Spiele gegen ihn sind wieder normale Spiele.",
              en: "You and {name} have had nothing against each other for a week. The rivalry is over, matches against him are normal matches again.",
            },
            { name: p.name }
          ),
        },
        state
      );
    }
    note(state, d, "ended", { pid: p.id, name: p.name, reason });
    ctx.events.emit("rivals:rivalry", { pid: p.id, level: null });
  }

  /** every pro the user has a relation with (both ways) */
  function checkAll(state, d) {
    const u = user(state);
    if (!u) return;
    const ids = new Set();
    for (const r of ctx.career.relations({ to: u.id })) if (/^\d+$/.test(r.from)) ids.add(Number(r.from));
    for (const r of ctx.career.relations({ from: u.id })) if (/^\d+$/.test(r.to)) ids.add(Number(r.to));
    for (const id of Object.keys(d.rivals)) ids.add(Number(id));
    for (const id of ids) check(state, d, id);
    // a week of calm ends it
    for (const [id, rec] of Object.entries(d.rivals)) {
      if (rec && rec.calm && L.daysBetween(rec.calm, state.currentDate) >= L.RULES.healDays) {
        const p = player(state, Number(id));
        if (p) end(state, d, p, "healed");
        else delete d.rivals[id];
      }
    }
    if (!rivalriesOn(state)) for (const id of Object.keys(d.rivals)) delete d.rivals[id];
  }

  const levelOf = (d, pid) => (d.rivals[pid] ? d.rivals[pid].level : null);

  // ------------------------------------------------------------------ official matches

  function scan(state, d) {
    const u = user(state);
    if (!u) return;
    const list = (state.fixtures || [])
      .filter((f) => f && f.played && f.id != null && !f.kickoff && !f.rlcShow && L.isDate(f.date) && f.date >= d.floor && !(f.id in d.seen))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
    for (const f of list) {
      const s = sidesOf(state, f);
      if (!s) continue;
      d.seen[f.id] = f.date;
      delete d.pressure[f.id];
      for (const oid of s.opp) {
        if (oid === u.id) continue;
        if (d.rivals[oid] || score(u.id, oid) || score(oid, u.id)) countMeeting(state, d, oid, f, s);
      }
      const rivals = s.opp.filter((id) => d.rivals[id]).sort((a, b) => (levelOf(d, b) === "nemesis" ? 1 : 0) - (levelOf(d, a) === "nemesis" ? 1 : 0));
      if (rivals.length) afterRivalMatch(state, d, u, f, s, rivals[0]);
      else if (!s.won) jabAfterLoss(state, d, u, f, s);
    }
    const keep = L.addDays(state.currentDate, -3);
    if (!d.floor || d.floor < keep) d.floor = keep;
    for (const [id, date] of Object.entries(d.seen)) if (date < d.floor) delete d.seen[id];
  }

  function afterRivalMatch(state, d, u, f, s, pid) {
    const p = player(state, pid);
    if (!p) return;
    const level = levelOf(d, pid);
    const k = strength(state);
    const mind = L.matchMind(s.won ? "won" : "lost", level, k);
    ctx.career.nudge(u, { mind }, s.won ? (level === "nemesis" ? "beat your nemesis" : "beat your rival") : level === "nemesis" ? "lost to your nemesis" : "lost to your rival");
    if (s.won && level === "nemesis") ctx.career.relate("fans", u.id, 2, "rivals: beat the nemesis");
    // the loser of a grudge match likes the winner even less
    if (s.won) ctx.career.relate(pid, u.id, -1.5, "rivals: lost the grudge match");
    else ctx.career.relate(u.id, pid, -1.5, "rivals: lost the grudge match");
    ctx.career.remember({
      type: "rival:meeting",
      text: `${u.name} ${s.won ? "beat" : "lost to"} ${p.name} (${s.score})`,
      players: [u.id, pid],
      teams: [f.homeId, f.awayId],
      data: { pid, level, won: s.won, score: s.score, fixtureId: f.id, final: s.final },
    });
    // y-social's series posts already let the rival react (it picks the strongest feelings first); without it, he speaks here
    if (!ctx.services.get("y-posts")) {
      const rel = score(pid, u.id);
      ypost(state, { author: pid, kind: s.won ? "showmatch_lost_salty" : "rival_jab", vars: { target: at(u), score: s.score }, tone: rel <= -40 ? "hostile" : "salty" });
    }
    const persona = L.personaOf(pid);
    const rand = ctx.career.rand(`rivals:meeting:${f.id}`);
    if (rand() < L.challengeChance({ why: "meeting", level, persona, rel: score(pid, u.id), lost: s.won })) d.queue.push({ pid, why: "meeting", date: state.currentDate });
    check(state, d, pid);
  }

  /** a rival enjoys the user's loss against someone else */
  function jabAfterLoss(state, d, u, f, s) {
    const rand = ctx.career.rand(`rivals:jab:${f.id}`);
    const list = Object.keys(d.rivals)
      .map(Number)
      .map((id) => player(state, id))
      .filter((p) => p && !p.retired && p.teamId !== u.teamId && !(d.jabs[p.id] && L.daysBetween(d.jabs[p.id], state.currentDate) < 4));
    if (!list.length) return;
    const p = list[Math.floor(rand() * list.length) % list.length];
    const chance = levelOf(d, p.id) === "nemesis" ? 0.5 : 0.35;
    if (rand() >= chance) return;
    d.jabs[p.id] = state.currentDate;
    const opp = team(state, f.homeId === u.teamId ? f.awayId : f.homeId);
    ypost(state, { author: p.id, kind: "rival_jab", vars: { target: at(u), opp: opp ? opp.name : "", score: s.score }, tone: levelOf(d, p.id) === "nemesis" ? "hostile" : "salty", mention: true });
    ctx.career.remember({ type: "rival:jab", text: `${p.name} mocks ${u.name}'s loss`, players: [u.id, p.id], data: { pid: p.id, fixtureId: f.id } });
  }

  /** match day against a rival's team: the pressure is felt once */
  function pressure(state, d) {
    const u = user(state);
    if (!u) return;
    for (const f of userFixturesOn(state, state.currentDate)) {
      if (f.played || d.pressure[f.id]) continue;
      const opp = opponentsOf(state, f).filter((id) => d.rivals[id]);
      if (!opp.length) continue;
      const level = opp.some((id) => levelOf(d, id) === "nemesis") ? "nemesis" : "rival";
      d.pressure[f.id] = 1;
      ctx.career.nudge(u, { mind: L.matchMind("before", level, strength(state)) }, level === "nemesis" ? "pressure: nemesis match" : "pressure: rival match");
    }
  }

  // ------------------------------------------------------------------ challenges

  const ERR = (error) => ({ ok: false, error });

  /** the next day without an official match of either side and without another showmatch */
  function nextFree(state, d, from, pids) {
    const teams = new Set(pids.map((id) => (player(state, id) || {}).teamId).filter((x) => x != null && x >= 0));
    const shows = new Set(d.ch.filter((c) => c.status === "scheduled" && c.when).map((c) => c.when));
    for (let i = 0; i <= L.RULES.lookAhead; i++) {
      const date = L.addDays(from, i);
      if (shows.has(date) || matchDay(state, date)) continue;
      const busy = (state.fixtures || []).some((f) => f && f.date === date && (teams.has(f.homeId) || teams.has(f.awayId)));
      if (!busy) return date;
    }
    return L.addDays(from, 1);
  }

  /**
   * A challenge. o: { from, to, format: "1v1", via: "y"|"dm"|"auto", postId?, text?, why?, duels? }.
   * duels: the user's [wins, losses] in ranked 1v1 against the pro (why "ranked": that is what it is about).
   * One side is always the user. The rules (one open challenge per pair, cooldowns, no challenge during a match ...)
   * are checked here.
   */
  function create(state, o) {
    if (!isOurs(state)) return ERR("career");
    const u = user(state);
    if (!u || !o) return ERR("bad");
    const from = Number(o.from);
    const to = Number(o.to);
    if ((o.format || "1v1") !== "1v1") return ERR("format");
    if (from === to || (from !== u.id && to !== u.id)) return ERR("bad");
    const other = player(state, from === u.id ? to : from);
    if (!other || other.retired || other.isUser) return ERR("player");
    if (ctx.game.matchRunning()) return ERR("match");
    if (o.why === "ranked" && from !== u.id && setting("npcChallenges", state) === false) return ERR("off");
    const d = data(state);
    if (o.postId != null) {
      // the same Y post again (y-social and the timeline both tell us): the challenge we already have
      const same = d.ch.find((c) => c.postId != null && String(c.postId) === String(o.postId));
      if (same) return same.from === from && same.to === to ? { ok: true, id: same.id, known: true } : ERR("known");
    }
    const open = d.ch.filter(isOpen);
    if (open.some((c) => otherOf(c, u.id) === other.id)) return ERR("open");
    if (open.length >= L.RULES.maxOpen) return ERR("full");
    if (from !== u.id && open.filter((c) => c.to === u.id).length >= L.RULES.maxNpcOpen) return ERR("full");
    const last = d.ch.find((c) => !isOpen(c) && otherOf(c, u.id) === other.id);
    if (last && last.closed && L.daysBetween(last.closed, state.currentDate) < L.RULES.pairCooldown) return ERR("cooldown");

    const c = {
      id: "rv" + (d.seq = (Number(d.seq) || 0) + 1),
      from,
      to,
      format: "1v1",
      via: o.via === "dm" || o.via === "auto" ? o.via : "y",
      postId: o.postId == null ? null : o.postId,
      text: o.text ? String(o.text).slice(0, 280) : "",
      status: "pending",
      created: state.currentDate,
      answerOn: from === u.id ? L.addDays(state.currentDate, 1) : null,
      expires: from === u.id ? null : L.addDays(state.currentDate, L.RULES.expireDays),
      why: o.why || (from === u.id ? "user" : "y"),
      bestOf: L.RULES.bestOf,
    };
    if (Array.isArray(o.duels) && o.duels.length === 2) c.duels = o.duels.map((n) => Math.max(0, Number(n) || 0));
    d.ch.unshift(c);
    if (c.postId == null && c.via !== "dm") {
      const rel = score(other.id, u.id);
      c.postId =
        from === u.id
          ? ypost(state, { ch: c, author: u.id, kind: "user_challenge", vars: { target: at(other) }, tone: rel <= -40 ? "hostile" : "tease" })
          : ypost(state, { ch: c, author: other.id, kind: "challenge", vars: { target: at(u), why: c.why }, tone: rel <= -40 ? "tease" : rel >= 20 ? "warm" : "neutral", mention: true });
    }
    ctx.career.remember({
      type: "challenge:sent",
      text: `${(player(state, from) || {}).name} challenges ${(player(state, to) || {}).name} to a 1v1`,
      players: [from, to],
      data: { id: c.id, from, to, format: "1v1", via: c.via, postId: c.postId },
    });
    changed(c);
    if (to === u.id) {
      d.npcLast = state.currentDate;
      if (!o.quiet) note(state, d, "challenged", { cid: c.id, pid: other.id, name: other.name, ...(c.duels ? { duels: c.duels } : {}) });
    }
    trimCh(d);
    return { ok: true, id: c.id };
  }

  function changed(c) {
    ctx.events.emit("rivals:challenge", { id: c.id, from: c.from, to: c.to, status: c.status });
  }

  function close(state, c, status) {
    c.status = status;
    c.closed = state.currentDate;
    changed(c);
  }

  function schedule(state, d, c) {
    c.status = "scheduled";
    c.accepted = state.currentDate;
    c.when = nextFree(state, d, state.currentDate, [c.from, c.to]);
    changed(c);
    if (c.when === state.currentDate) c.told = state.currentDate;
  }

  /** side effects for the user (and the pro) from a table row of L.SIDE */
  function apply(state, u, p, row, why) {
    const k = strength(state);
    if (row.toUser) ctx.career.relate(p.id, u.id, row.toUser, why);
    if (row.toPro) ctx.career.relate(u.id, p.id, row.toPro, why);
    if (row.fans) ctx.career.relate("fans", u.id, row.fans, why);
    if (row.mind) ctx.career.nudge(u, { mind: L.r1(row.mind * k) }, why.replace(/^rivals: /, ""));
    if (row.npcFans) ctx.career.relate("fans", p.id, row.npcFans, why);
    if (row.npcMind) ctx.career.nudge(p, { mind: row.npcMind }, why.replace(/^rivals: /, ""));
  }

  /** the user answers a pro's challenge */
  function answer(state, id, how, opts) {
    if (!isOurs(state)) return ERR("career");
    const d = data(state);
    const c = findCh(d, id);
    const u = user(state);
    if (!c) return ERR("unknown");
    if (c.status !== "pending") return ERR("closed");
    if (c.to !== u.id) return ERR("not-yours");
    if (ctx.game.matchRunning()) return ERR("match");
    const p = player(state, c.from);
    if (!p) return ERR("player");
    const own = !!(opts && opts.post);
    if (how === "accept") {
      schedule(state, d, c);
      ctx.career.remember({ type: "challenge:accepted", text: `${u.name} accepts ${p.name}'s 1v1`, players: [p.id, u.id], data: { id: c.id, from: c.from, to: c.to, by: u.id, when: c.when } });
      if (own) ypost(state, { ch: c, author: u.id, kind: "challenge_accept", vars: { target: at(p) }, replyTo: c.postId });
      return { ok: true, when: c.when };
    }
    if (how === "decline") {
      close(state, c, "declined");
      c.by = u.id;
      apply(state, u, p, L.SIDE.userDeclines, "rivals: declined a 1v1");
      ctx.career.remember({ type: "challenge:declined", text: `${u.name} declines ${p.name}'s 1v1`, players: [p.id, u.id], data: { id: c.id, from: c.from, to: c.to, by: u.id } });
      if (own) ypost(state, { ch: c, author: u.id, kind: "challenge_decline", vars: { target: at(p) }, replyTo: c.postId });
      const rand = ctx.career.rand(`rivals:dodge:${c.id}`);
      if (L.BIG_MOUTH.has(L.personaOf(p.id)) || rand() < 0.5) ypost(state, { ch: c, author: p.id, kind: "challenge_dodged", vars: { target: at(u) }, replyTo: c.postId, tone: "tease", mention: true });
      return { ok: true };
    }
    return ERR("how");
  }

  /** a pro answers the user's challenge (the day after) */
  function npcDecides(state, d, c) {
    const u = user(state);
    const p = player(state, c.to);
    if (!u || !p || p.retired) {
      close(state, c, "expired");
      return;
    }
    const rand = ctx.career.rand(`rivals:answer:${c.id}`);
    const rel = score(p.id, u.id);
    const persona = L.personaOf(p.id);
    const res = L.npcAnswer({ persona, rel, gap: (Number(p.rating) || 0) - (Number(u.rating) || 0), npcFollowers: p.followers, userFollowers: u.followers }, rand);
    if (res === "accept") {
      schedule(state, d, c);
      ctx.career.remember({ type: "challenge:accepted", text: `${p.name} accepts ${u.name}'s 1v1`, players: [u.id, p.id], data: { id: c.id, from: c.from, to: c.to, by: p.id, when: c.when } });
      ypost(state, { ch: c, author: p.id, kind: "challenge_accept", vars: { target: at(u) }, replyTo: c.postId, tone: rel <= -40 ? "tease" : "warm" });
    } else {
      close(state, c, "declined");
      c.by = p.id;
      c.snub = res === "snub";
      if (res === "snub") apply(state, u, p, L.SIDE.snubbed, "rivals: snub");
      else apply(state, u, p, L.SIDE.npcDeclines, "rivals: declined a 1v1");
      ctx.career.remember({ type: "challenge:declined", text: `${p.name} ${res === "snub" ? "ignores" : "declines"} ${u.name}'s 1v1`, players: [u.id, p.id], data: { id: c.id, from: c.from, to: c.to, by: p.id, snub: res === "snub" } });
      ypost(state, { ch: c, author: p.id, kind: res === "snub" ? "challenge_snub" : "challenge_decline", vars: { target: at(u) }, replyTo: c.postId, tone: res === "snub" ? "hostile" : "neutral" });
    }
    note(state, d, "answered", { cid: c.id, pid: p.id, name: p.name, res, when: c.when || null });
  }

  /** the user's open challenges move on: answers, expiry, missed showmatches */
  function tickChallenges(state, d) {
    const u = user(state);
    const today = state.currentDate;
    for (const c of d.ch.slice()) {
      if (!isOpen(c)) continue;
      const otherId = otherOf(c, u.id);
      const p = player(state, otherId);
      if (c.status === "pending" && c.from === u.id && c.answerOn && c.answerOn <= today) npcDecides(state, d, c);
      else if (c.status === "pending" && c.to === u.id && c.expires && c.expires <= today) {
        close(state, c, "expired");
        if (p) {
          apply(state, u, p, L.SIDE.userIgnores, "rivals: ignored a 1v1");
          const rand = ctx.career.rand(`rivals:expire:${c.id}`);
          if (L.BIG_MOUTH.has(L.personaOf(p.id)) || rand() < 0.5) ypost(state, { ch: c, author: p.id, kind: "challenge_dodged", vars: { target: at(u) }, replyTo: c.postId, tone: "tease", mention: true });
        }
        ctx.career.remember({ type: "challenge:expired", text: `${u.name} let ${p ? p.name : "?"}'s 1v1 expire`, players: [c.from, c.to], data: { id: c.id, from: c.from, to: c.to } });
        note(state, d, "expired", { cid: c.id, pid: otherId, name: p ? p.name : "" });
      } else if (c.status === "scheduled" && c.when && c.when < today) {
        // not played on its day: the game's model plays it, the user hears about it
        const r = play(state, d, c, { auto: true });
        if (r && r.ok) note(state, d, "played", { cid: c.id, pid: otherId, name: p ? p.name : "", won: r.won, score: r.score });
      } else if (c.status === "scheduled" && c.when === today && c.told !== today) {
        c.told = today;
        note(state, d, "today", { cid: c.id, pid: otherId, name: p ? p.name : "" });
      }
    }
    trimCh(d);
  }

  // ------------------------------------------------------------------ the showmatch

  /** goals per game of each side, from the game's model (every rating modifier counts: condition, chemistry ...) */
  function ratesFor(state, a, b) {
    const sm = ctx.game.get("league", "simModel");
    const cars = league("simCars");
    if (sm && typeof sm.rates === "function" && cars) {
      const r = sm.rates(cars(state, [a.id], null), cars(state, [b.id], null));
      if (r && isFinite(r.home) && isFinite(r.away)) return { home: r.home, away: r.away, share: isFinite(r.share) ? r.share : 0.5, model: "game" };
    }
    const mr = league("matchRating");
    const ra = mr ? Number(mr(a)) || a.rating : a.rating;
    const rb = mr ? Number(mr(b)) || b.rating : b.rating;
    return { ...L.fallbackRates(Number(ra) || 70, Number(rb) || 70), model: "rating" };
  }

  function play(state, d, c, opts) {
    const u = user(state);
    const a = player(state, c.from);
    const b = player(state, c.to);
    if (!u || !a || !b) return ERR("player");
    const rates = ratesFor(state, a, b);
    const rand = ctx.career.rand(`rivals:show:${c.id}:${c.when || state.currentDate}`);
    const gp = league("poisson");
    const res = L.playShowmatch(rates, rand, { bestOf: c.bestOf || L.RULES.bestOf, poisson: gp ? (lambda, r) => gp(lambda, r) : undefined });
    return settle(state, d, c, res, { played: "sim", model: rates.model, auto: !!(opts && opts.auto), rand });
  }

  /**
   * A showmatch is over (simulated, or played in Rocket League): its result counts. `res`: { games: [[a, b, ot]],
   * score: [a, b], winner: 0|1 }, side 0 being the challenger (c.from). `how`: { played: "sim"|"rl", model, auto, rand }.
   */
  function settle(state, d, c, res, how) {
    const u = user(state);
    const a = player(state, c.from);
    const b = player(state, c.to);
    if (!u || !a || !b) return ERR("player");
    const p = a.id === u.id ? b : a;
    const rates = { model: how.model };
    const rand = how.rand || ctx.career.rand(`rivals:show:${c.id}:${state.currentDate}:rl`);
    const opts = { auto: how.auto };
    const userIsA = a.id === u.id;
    const won = (res.winner === 0) === userIsA;
    const level = levelOf(d, p.id);
    const mine = userIsA ? res.score : [res.score[1], res.score[0]];
    const scoreText = `${mine[0]}-${mine[1]}`;
    c.status = "played";
    c.closed = state.currentDate;
    c.result = { score: res.score, games: res.games, winner: won ? u.id : p.id, played: how.played, model: rates.model, date: state.currentDate, auto: !!(opts && opts.auto), level };
    c.reacted = null;

    // what it does
    const k = strength(state);
    const fx = { mind: L.showMind(won, level, k), fans: L.showFans(won, level), followers: 0 };
    ctx.career.nudge(u, { mind: fx.mind }, won ? "showmatch won" : "showmatch lost");
    ctx.career.nudge(p, { mind: won ? -2 : 2 }, won ? "showmatch lost" : "showmatch won");
    ctx.career.relate("fans", u.id, fx.fans, won ? "rivals: showmatch won" : "rivals: showmatch lost");
    const bump = league("bumpFollowers");
    if (bump) {
      safe("followers", () => {
        fx.followers = Number(bump(state, u, L.showReach(won, level), rand)) || 0;
        bump(state, p, won ? 0.5 : 1.5, rand);
      });
    }
    c.result.fx = fx;
    const m = meetOf(d, p.id);
    if (won) m.sw = (m.sw || 0) + 1;
    else m.sl = (m.sl || 0) + 1;
    m.last = { date: state.currentDate, kind: "show", won, score: scoreText };

    // the pro speaks first: GG or salt, by relation and personality
    const rel = score(p.id, u.id);
    const persona = L.personaOf(p.id);
    const sour = rel <= -40 && persona !== "humble" && persona !== "pro";
    const npcScore = `${mine[1]}-${mine[0]}`;
    if (won) ctx.career.relate(p.id, u.id, sour ? -2 : 2, sour ? "rivals: showmatch lost (salty)" : "rivals: showmatch lost (gg)");
    else ctx.career.relate(p.id, u.id, 1, "rivals: showmatch won");
    c.npcPost = ypost(state, {
      ch: c,
      author: p.id,
      kind: won ? (sour ? "showmatch_lost_salty" : "showmatch_lost") : rel >= 20 ? "showmatch_won_warm" : "showmatch_won",
      vars: { target: at(u), score: npcScore, games: res.games.map((g) => `${userIsA ? g[1] : g[0]}-${userIsA ? g[0] : g[1]}`).join(", ") },
      tone: won ? (sour ? "salty" : "warm") : rel >= 20 ? "warm" : "tease",
      replyTo: c.postId,
      mention: true,
    });
    ctx.career.remember({
      type: "challenge:played",
      text: `${a.name} vs ${b.name} 1v1: ${res.score[0]}-${res.score[1]}`,
      players: [a.id, b.id],
      data: { id: c.id, from: c.from, to: c.to, format: "1v1", score: res.score, winner: c.result.winner, played: how.played, level },
    });
    changed(c);
    check(state, d, p.id);
    ctx.log.info(`showmatch ${a.name} vs ${b.name}: ${res.score[0]}-${res.score[1]} (${how.played === "rl" ? "played in Rocket League" : `${rates.model} model`})`);
    return { ok: true, id: c.id, won, score: scoreText, games: res.games.map((g) => (userIsA ? [g[0], g[1], g[2]] : [g[1], g[0], g[2]])), level, name: p.name, effects: fx, model: rates.model };
  }

  // ------------------------------------------------------------------ the showmatch in Rocket League

  // A showmatch can be played for real: a 1v1 series in Rocket League against the pro's bot (at his own strength),
  // started through the game's own match start like a Kick Off match. The fixture is ours alone and leaves the
  // career again once the game is through with it: its stats go into a sink (season, records and form stay
  // untouched), the game's posts, post prompt and the rest of its day are skipped. The result counts like a
  // simulated one (settle). Not played (cancelled, the game could not start): the showmatch stays scheduled.
  const LIVE_HOOKS = ["league:withIntlStats", "league:applySeriesResult", "league:adjustUserStrength", "league:socialAfterMatch", "league:openUserPostPrompt", "league:nextUserSeries", "league:applyUserResult"];
  const SKIP_PRIORITY = 5000; // outermost, as ranked's: no plugin around these game parts sees our fixture
  let liveOff = null;
  let inShow = 0;
  const isShow = (fx) => !!(fx && fx.rlcShow);
  const showFixtures = (state) => (state && Array.isArray(state.fixtures) ? state.fixtures.filter(isShow) : []);
  const mainFn = (name) => {
    const f = ctx.game.get("main", name);
    return typeof f === "function" ? f : null;
  };

  function installLive() {
    if (liveOff) return true;
    if (!LIVE_HOOKS.every((id) => ctx.hooks.has(id))) return false;
    const offs = [];
    const any = { anyCareer: true };
    const top = { anyCareer: true, priority: SKIP_PRIORITY };
    offs.push(
      ctx.hooks.around(
        "league:withIntlStats",
        (next, s, fx, lineups, fn, ...rest) => {
          if (!isShow(fx)) return next(s, fx, lineups, fn, ...rest);
          const swapped = [];
          const seen = new Set();
          for (const id of [].concat(...(lineups || []))) {
            if (seen.has(id)) continue;
            seen.add(id);
            const p = player(s, id);
            if (!p) continue;
            swapped.push([p, p.season]);
            p.season = { games: 0, goals: 0, assists: 0, saves: 0, shots: 0, mvps: 0, wins: 0, losses: 0 };
          }
          inShow++;
          try {
            return fn();
          } finally {
            inShow--;
            for (const [p, season] of swapped) p.season = season;
          }
        },
        any
      )
    );
    offs.push(ctx.hooks.around("league:applySeriesResult", (next, ...args) => (inShow > 0 ? undefined : next(...args)), top));
    offs.push(ctx.hooks.around("league:adjustUserStrength", (next, ...args) => (inShow > 0 ? undefined : next(...args)), top));
    offs.push(ctx.hooks.around("league:socialAfterMatch", (next, s, rand, fx, ...rest) => (isShow(fx) ? undefined : next(s, rand, fx, ...rest)), top));
    offs.push(ctx.hooks.around("league:openUserPostPrompt", (next, s, rand, fx, ...rest) => (isShow(fx) ? undefined : next(s, rand, fx, ...rest)), top));
    offs.push(
      ctx.hooks.around(
        "league:nextUserSeries",
        (next, s, rand, fid, ...rest) => {
          const fx = (s && Array.isArray(s.fixtures) ? s.fixtures : []).find((f) => f && f.id === fid);
          return isShow(fx) ? null : next(s, rand, fid, ...rest);
        },
        top
      )
    );
    // Rocket League's score line and kick-off card: the two players, no club crests ("SHOWMATCH 1V1"), as ranked
    if (ctx.hooks.has("main:scoreBugSpec")) {
      offs.push(
        ctx.hooks.after(
          "main:scoreBugSpec",
          (spec, args) => {
            const fx = args && args[0];
            if (!isShow(fx) || !spec) return spec;
            return safe("score line", () => L.showBug(spec, bugInfo(ctx.game.state(), fx)), spec);
          },
          any
        )
      );
    }
    // the game's full-time cards in Rocket League show the clubs: none for a showmatch (its result is in the hub),
    // as for ranked; the rest of the game's flow after the series stays as it is
    if (ctx.hooks.has("main:raiseCurtain")) {
      offs.push(
        ctx.hooks.around(
          "main:raiseCurtain",
          (next, fx, kind, ...rest) => (isShow(fx) && (kind === "game" || kind === "series") ? Promise.resolve() : next(fx, kind, ...rest)),
          top
        )
      );
    }
    offs.push(
      ctx.hooks.after(
        "league:applyUserResult",
        (r, args) => {
          const s = args[0];
          const fx = args[1];
          if (isShow(fx) && fx.played && !fx.rlcShow.done) safe("showmatch result", () => finishLive(s, fx));
          return r;
        },
        any
      )
    );
    liveOff = offs;
    return true;
  }

  /** the names for the score line: the user and the pro (not the clubs of the fixture) */
  function bugInfo(state, fx) {
    const u = player(state, fx.rlcShow.uid != null ? fx.rlcShow.uid : state.userPlayerId);
    const p = player(state, fx.rlcShow.pid);
    return { you: u ? u.name : "You", pro: p ? p.name : "?", level: fx.rlcShow.level || null };
  }

  // The first kickoff waits for the user, as in ranked: our BakkesMod plugin holds the countdown of the first
  // kickoff until Rocket League is in front and a key or button is pressed. Ranked's setting "First kickoff waits
  // for you" decides (on when ranked is not there).
  let holdOpen = null;
  // the showmatch that just ended in Rocket League: the match report comes from the plugin a moment after the
  // fixture left the career, and names the winner when it knows it was a showmatch (match-report, recentLive)
  let lastLive = null;
  const RECENT_LIVE_MS = 60000;
  const bmPlugin = () => (ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null);
  function holdWanted() {
    const rk = ctx.services.has("ranked") ? ctx.services.get("ranked") : null;
    return !rk || typeof rk.holdKickoff !== "function" || safe("ranked holdKickoff", () => rk.holdKickoff() !== false, true);
  }
  function sendHold(fid) {
    if (!holdWanted()) return false;
    const bm = bmPlugin();
    if (!bm || typeof bm.send !== "function") return false;
    if (!safe("hold kickoff", () => bm.send("hold-kickoff", { match: fid, on: true, release: "focus+input", timeout: 300 }), false)) return false;
    holdOpen = fid;
    return true;
  }
  function clearHold(why) {
    if (holdOpen == null) return;
    const fid = holdOpen;
    holdOpen = null;
    const bm = bmPlugin();
    if (bm && typeof bm.send === "function") safe("hold clear", () => bm.send("hold-kickoff", { match: fid, on: false }), false);
    ctx.log.info(`showmatch: kickoff hold off (${why})`);
  }
  function uninstallLive() {
    if (!liveOff) return;
    for (const off of liveOff) safe("unhook", () => off());
    liveOff = null;
  }

  /** can a showmatch start in Rocket League now: { ok } or { ok: false, why } */
  function liveStatus(state) {
    if (setting("playInRL", state) === false) return { ok: false, why: "off" };
    if (!mainFn("playMatch") || !LIVE_HOOKS.every((id) => ctx.hooks.has(id))) return { ok: false, why: "game" };
    if (state.pendingMatch != null || ctx.game.matchRunning()) return { ok: false, why: "match" };
    const rb = mainFn("rlbotAvailable");
    if (rb && !safe("rlbotAvailable", () => !!rb(), true)) return { ok: false, why: "bots" };
    return { ok: true };
  }

  /** the sides' clubs: the user's, the pro's (another club for the line-up when he plays in the user's) */
  function clubsFor(state, u, p) {
    const home = team(state, u.teamId) || (state.teams || []).find((t) => t && t.id >= 0) || null;
    let away = team(state, p.teamId);
    if (!away || !home || away.id === home.id) away = (state.teams || []).find((t) => t && t.id >= 0 && (!home || t.id !== home.id)) || null;
    return { home, away };
  }

  const LIVE_BEST_OF = [1, 3, 5, 7];
  const LIVE_MINUTES = [1, 2, 3, 4, 5, 10];
  /** the format the user picked (or the last one, or best of 3 with 5-minute games) */
  function liveFormat(d, o) {
    const last = d.liveLast || {};
    const pick = (v, list, def) => (list.includes(Number(v)) ? Number(v) : list.includes(Number(def)) ? Number(def) : null);
    return { bestOf: pick(o && o.bestOf, LIVE_BEST_OF, last.bestOf) || 3, minutes: pick(o && o.minutes, LIVE_MINUTES, last.minutes) || 5 };
  }

  function playLive(state, d, c, o) {
    const u = user(state);
    const p = player(state, otherOf(c, u ? u.id : null));
    if (!u || !p || p.retired) return ERR("player");
    const st = liveStatus(state);
    if (!st.ok) return ERR(st.why);
    const { home, away } = clubsFor(state, u, p);
    if (!home || !away) return ERR("player");
    const fid = state.nextId++;
    const format = liveFormat(d, o);
    const bestOf = format.bestOf;
    const fx = {
      id: fid,
      kickoff: true,
      teamSize: 1,
      lineups: { [home.id]: [u.id], [away.id]: [p.id] },
      homeId: home.id,
      awayId: away.id,
      date: state.currentDate,
      played: false,
      overtime: false,
      userPlayed: false,
      bestOf,
      games: [],
      homeWins: 0,
      awayWins: 0,
      homeGoals: 0,
      awayGoals: 0,
      scorerIds: [],
      assistIds: [],
      stage: "showmatch",
      // a fixture with a mode is left alone by the plugins that count official ones (records, ...)
      mode: "showmatch",
      round: 0,
      // the length of each game (career-settings plays it: 1 to 4 minutes through our BakkesMod plugin)
      rlcMinutes: format.minutes,
      rlcShow: { cid: c.id, pid: p.id, uid: u.id, level: levelOf(d, p.id) || null, done: false, at: Date.now() },
    };
    state.fixtures.push(fx);
    if (!installLive()) {
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      return ERR("game");
    }
    c.live = { fixtureId: fid, at: Date.now() };
    c.bestOf = bestOf;
    d.liveLast = { bestOf, minutes: format.minutes };
    safe("hold kickoff", () => sendHold(fid));
    try {
      const r = mainFn("playMatch")(fid, false);
      if (r && typeof r.then === "function") r.catch((e) => ctx.log.warn("playMatch: " + (e && e.message)));
    } catch (e) {
      ctx.log.error("showmatch: playMatch failed:", e);
      clearHold("the match did not start");
      c.live = null;
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      if (!showFixtures(state).length) uninstallLive();
      return ERR("game");
    }
    ctx.log.info(`showmatch ${u.name} vs ${p.name} in Rocket League: fixture ${fid}, best of ${bestOf}, ${format.minutes} min a game (${home.name} vs ${away.name})`);
    return { ok: true, started: true, fixtureId: fid };
  }

  function finishLive(state, fx) {
    fx.rlcShow.done = true;
    lastLive = { at: Date.now(), fixtureId: fx.id };
    if (holdOpen === fx.id) clearHold("showmatch over");
    const d = data(state);
    const c = findCh(d, fx.rlcShow.cid);
    if (!c || c.status !== "scheduled") {
      ctx.log.warn("showmatch result without its challenge: ignored");
      return;
    }
    const u = user(state);
    const userIsA = !!u && c.from === u.id;
    // home is the user's side; side 0 of a result is the challenger
    const games = (fx.games || []).map((g) => {
      const h = Number(g && g.homeGoals) || 0;
      const a = Number(g && g.awayGoals) || 0;
      const ot = !!(g && g.overtime);
      return userIsA ? [h, a, ot] : [a, h, ot];
    });
    const hw = Number(fx.homeWins) || 0;
    const aw = Number(fx.awayWins) || 0;
    const score = userIsA ? [hw, aw] : [aw, hw];
    if (score[0] === score[1]) {
      ctx.log.warn(`showmatch fixture ${fx.id} ended without a winner (${hw}-${aw}): stays scheduled`);
      c.live = null;
      return;
    }
    c.live = null;
    const r = settle(state, d, c, { games, score, winner: score[0] > score[1] ? 0 : 1 }, { played: "rl", model: "rl", auto: false });
    if (r && r.ok) ctx.ui.push("result", r);
    const later = typeof queueMicrotask === "function" ? queueMicrotask : (f) => Promise.resolve().then(f);
    later(() => safe("purge", () => purge(ctx.game.state())));
  }

  /** our fixtures leave the career: played ones once the game is done, unplayed ones that are not being played */
  // With Rocket League still closed, the game's match start reports "finished" at once and opens the game, then
  // loads the match: a showmatch that was just started and is not played yet stays for a while (taken away before
  // the game could load it, the showmatch never started; seen 2026-12-20).
  const STARTING_MS = 3 * 60 * 1000;
  function purge(state, fresh) {
    if (!state) return 0;
    const list = showFixtures(state);
    let n = 0;
    for (const fx of list) {
      if (state.pendingMatch === fx.id) continue;
      if (!fresh && !fx.played && fx.rlcShow && fx.rlcShow.at && Date.now() - fx.rlcShow.at < STARTING_MS) continue;
      if (holdOpen === fx.id) clearHold("showmatch left the career");
      // a series that was decided but never counted (the hub stopped before its end, or it was made shorter): it
      // counts now, with the games that were played
      const need = Math.floor((Number(fx.bestOf) || 1) / 2) + 1;
      if (fx.rlcShow && !fx.rlcShow.done && Math.max(Number(fx.homeWins) || 0, Number(fx.awayWins) || 0) >= need) {
        ctx.log.info(`showmatch fixture ${fx.id}: decided (${fx.homeWins}-${fx.awayWins}, best of ${fx.bestOf}) but not counted yet: counted now`);
        safe("late result", () => finishLive(state, fx));
        fx.played = true;
      }
      if (!fx.played) {
        const c = findCh(data(state), fx.rlcShow.cid);
        if (c && c.live && c.live.fixtureId === fx.id) c.live = null;
        ctx.log.info(`showmatch fixture ${fx.id} not played: the showmatch stays scheduled`);
      }
      state.fixtures = state.fixtures.filter((f) => f !== fx);
      n++;
    }
    if (!showFixtures(state).length) uninstallLive();
    if (n && !ctx.game.matchRunning()) safe("save", () => ctx.game.save());
    return n;
  }

  /** the user's word after a showmatch: respect, trash talk or nothing */
  function react(state, d, c, how) {
    const u = user(state);
    const p = player(state, otherOf(c, u.id));
    if (!p) return ERR("player");
    if (c.status !== "played" || !c.result) return ERR("closed");
    if (c.reacted) return ERR("done");
    if (L.daysBetween(c.result.date, state.currentDate) > L.RULES.reactDays) return ERR("late");
    if (!["respect", "trash", "none"].includes(how)) return ERR("how");
    const won = c.result.winner === u.id;
    const level = levelOf(d, p.id) || c.result.level;
    const r = L.reaction(how, won, level);
    const why = how === "respect" ? "rivals: respect after a showmatch" : how === "trash" ? "rivals: trash talk after a showmatch" : "rivals: silence after a showmatch";
    if (r.toUser) ctx.career.relate(p.id, u.id, r.toUser, why);
    if (r.toPro) ctx.career.relate(u.id, p.id, r.toPro, why);
    if (r.fans) ctx.career.relate("fans", u.id, r.fans, why);
    if (r.mind) ctx.career.nudge(u, { mind: L.r1(r.mind * strength(state)) }, why.replace(/^rivals: /, ""));
    c.reacted = how;
    if (how !== "none") {
      const mine = c.from === u.id ? c.result.score : [c.result.score[1], c.result.score[0]];
      ypost(state, { ch: c, author: u.id, kind: how === "respect" ? "showmatch_respect" : "showmatch_trash", vars: { target: at(p), score: `${mine[0]}-${mine[1]}` }, replyTo: c.npcPost != null ? c.npcPost : c.postId, tone: how === "respect" ? "warm" : "hostile" });
    }
    ctx.career.remember({ type: "challenge:reaction", text: `${u.name} after the 1v1 vs ${p.name}: ${how}`, players: [u.id, p.id], data: { id: c.id, how, won } });
    check(state, d, p.id);
    return { ok: true, how, rel: score(p.id, u.id) };
  }

  // ------------------------------------------------------------------ NPCs challenge the user

  function npcChallenges(state, d) {
    const u = user(state);
    if (!u || u.retired || setting("npcChallenges", state) === false) return;
    try {
      const rtp = ctx.services && ctx.services.has("road-to-pro") ? ctx.services.get("road-to-pro") : null;
      if (rtp && typeof rtp.isUnknown === "function" && rtp.isUnknown(state)) return;
    } catch (e) {
      /* ignore */
    }
    const today = state.currentDate;
    d.queue = d.queue.filter((q) => q && L.isDate(q.date) && L.daysBetween(q.date, today) <= 3);
    if (matchDay(state, today)) return;
    const asked = (pid) => create(state, { from: pid, to: u.id, via: "y" });
    // after a sharp exchange or a grudge match: the pro who has a reason, first
    while (d.queue.length) {
      const q = d.queue.shift();
      const p = player(state, q.pid);
      if (!p || p.retired || p.teamId === u.teamId) continue;
      const rand = ctx.career.rand(`rivals:queue:${q.pid}:${q.date}:${today}`);
      const chance = q.why === "meeting" ? 1 : L.challengeChance({ why: q.why, level: levelOf(d, q.pid), persona: L.personaOf(q.pid), rel: score(q.pid, u.id) });
      if (rand() >= chance) continue;
      const r = asked(q.pid);
      if (r.ok) {
        const c = findCh(d, r.id);
        if (c) c.why = q.why;
        return;
      }
    }
    // a big mouth on a quiet day
    const f = L.freqOf(setting("frequency", state));
    if (d.npcLast && L.daysBetween(d.npcLast, today) < f.gap) return;
    const rand = ctx.career.rand(`rivals:day:${today}:${u.id}`);
    if (rand() >= f.day) return;
    const pool = [];
    for (const p of state.players || []) {
      if (!p || p.retired || p.isUser || p.id === u.id || p.teamId === u.teamId || p.teamId == null || p.teamId < 0) continue;
      if ((Number(p.rating) || 0) < (Number(u.rating) || 0) - 10) continue;
      const level = levelOf(d, p.id);
      const rel = score(p.id, u.id);
      const mouth = L.BIG_MOUTH.has(L.personaOf(p.id));
      if (!level && rel > -25 && !mouth) continue;
      pool.push({ p, w: level === "nemesis" ? 4 : level === "rival" ? 3 : rel <= -25 ? 2 : 1 });
    }
    if (!pool.length) return;
    let x = rand() * pool.reduce((s, e) => s + e.w, 0);
    const pick = pool.find((e) => (x -= e.w) < 0) || pool[pool.length - 1];
    const r = asked(pick.p.id);
    if (r.ok) {
      const c = findCh(d, r.id);
      if (c) c.why = "random";
    }
  }

  // ------------------------------------------------------------------ y-social's earlier challenges (read once)

  function fromYChallenge(state, d, e) {
    const u = user(state);
    const x = e && e.data;
    if (!u || !x || x.to !== u.id || x.from == null) return;
    const known = x.postId != null ? d.ch.find((c) => c.postId != null && String(c.postId) === String(x.postId)) : null;
    if (known) {
      if (known.status === "pending" && known.to === u.id) answer(state, known.id, x.accepted ? "accept" : "decline");
      return;
    }
    if (!x.accepted) return;
    const r = create(state, { from: x.from, to: u.id, via: "y", postId: x.postId, why: "migrated", quiet: true });
    if (r.ok && !r.known) {
      const c = findCh(d, r.id);
      if (c) schedule(state, d, c);
    }
  }

  function migrate(state, d) {
    if (d.migrated) return;
    d.migrated = true;
    const since = L.addDays(state.currentDate, -30);
    for (const e of ctx.career.memory({ type: "y:challenge", since }).slice(0, 3).reverse()) safe("y:challenge", () => fromYChallenge(state, d, e));
  }

  // ------------------------------------------------------------------ the day, the match, the career

  function init(state, d) {
    if (!d.floor) d.floor = state.currentDate;
  }

  function daily(state) {
    if (!isOurs(state)) return;
    const d = data(state);
    init(state, d);
    scan(state, d);
    if (d.lastDay === state.currentDate) return;
    d.lastDay = state.currentDate;
    checkAll(state, d);
    tickChallenges(state, d);
    pressure(state, d);
    migrate(state, d);
    npcChallenges(state, d);
  }

  ctx.events.on("game:day-advanced", ({ state }) => safe("day", () => daily(state)));
  ctx.events.on("game:match-finished", ({ state, ok }) =>
    safe("match", () => {
      // a start that failed or was cancelled (ok false) goes at once; a "finished" right after the start may be the
      // game opening Rocket League first (purge keeps a fresh fixture for a while)
      if (state && state.pendingMatch == null && showFixtures(state).length) purge(state, ok === false);
      if (ok === false || !isOurs(state)) return;
      const d = data(state);
      init(state, d);
      scan(state, d);
    })
  );
  ctx.events.on("game:career-loaded", ({ state }) =>
    safe("load", () => {
      if (state && state.pendingMatch == null && showFixtures(state).length) purge(state, true);
      if (!isOurs(state)) return;
      const d = data(state);
      init(state, d);
      checkAll(state, d);
      migrate(state, d);
    })
  );

  // relations move: a rivalry may start, grow or calm down right now
  ctx.events.on("career:relation", (e) =>
    safe("relation", () => {
      const state = ctx.game.state();
      if (!e || !isOurs(state)) return;
      const uid = String(state.userPlayerId);
      const other = String(e.from) === uid ? String(e.to) : String(e.to) === uid ? String(e.from) : null;
      if (!other || !/^\d+$/.test(other)) return;
      check(state, data(state), Number(other));
    })
  );

  // what others write into the career's memory
  ctx.events.on("career:remember", (e) =>
    safe("timeline", () => {
      const state = ctx.game.state();
      if (!e || !isOurs(state)) return;
      const u = user(state);
      const d = data(state);
      const x = e.data || {};
      if (e.type === "y:reply" && x.author != null && ["feindlich", "kritisch", "mutig"].includes(x.tone)) {
        const p = player(state, Number(x.author));
        if (p && p.teamId !== u.teamId && !d.queue.some((q) => q.pid === p.id)) d.queue.push({ pid: p.id, why: "exchange", date: state.currentDate });
      } else if (e.type === "y:post" && x.sit === "challenge" && x.from != null && x.postId != null) {
        // a pro challenged the user on Y without asking us (an older y-social): it becomes a real challenge
        create(state, { from: Number(x.from), to: u.id, via: "y", postId: x.postId, why: "y" });
      } else if (e.type === "y:challenge") {
        fromYChallenge(state, d, e);
      }
    })
  );

  // ------------------------------------------------------------------ the service (y-social and others)

  ctx.services.provide("rivals", {
    /** a showmatch played in Rocket League that ended in the last minute: { fixtureId } or null */
    recentLive: () => (lastLive && Date.now() - lastLive.at < RECENT_LIVE_MS ? { fixtureId: lastLive.fixtureId } : null),
    challenge: (o) => safe("challenge", () => create(ctx.game.state(), o || {}), ERR("error")),
    answer: (id, how, opts) => safe("answer", () => answer(ctx.game.state(), id, how, opts), ERR("error")),
    open: () =>
      safe(
        "open",
        () => {
          const state = ctx.game.state();
          if (!isOurs(state)) return [];
          return data(state)
            .ch.filter(isOpen)
            .map((c) => ({ id: c.id, from: c.from, to: c.to, format: c.format, status: c.status, when: c.when || null, postId: c.postId, text: c.text || "" }));
        },
        []
      ),
    rivalry: (pid) =>
      safe(
        "rivalry",
        () => {
          const state = ctx.game.state();
          if (!isOurs(state)) return null;
          const d = data(state);
          const rec = d.rivals[Number(pid)];
          if (!rec) return null;
          const m = d.meet[Number(pid)] || {};
          return { level: rec.level, since: rec.since, why: reasons(state, d, Number(pid)), h2h: { w: (m.w || 0) + (m.sw || 0), l: (m.l || 0) + (m.sl || 0) }, last: m.last || null };
        },
        null
      ),
  });

  // ------------------------------------------------------------------ the window

  function personOut(state, id) {
    const p = player(state, id);
    if (!p) return { id, name: "?", team: "" };
    const t = team(state, p.teamId);
    return { id: p.id, name: p.name, team: t ? t.name : "", rating: Number(p.rating) || 0, followers: p.followers || 0, retired: !!p.retired };
  }

  /** can the user challenge this pro now? null = yes, else the reason */
  function blocked(state, d, pid) {
    const u = user(state);
    const p = player(state, pid);
    if (!p || p.retired || p.id === u.id) return "player";
    const open = d.ch.filter(isOpen);
    if (open.some((c) => otherOf(c, u.id) === pid)) return "open";
    if (open.length >= L.RULES.maxOpen) return "full";
    const last = d.ch.find((c) => !isOpen(c) && otherOf(c, u.id) === pid);
    if (last && last.closed && L.daysBetween(last.closed, state.currentDate) < L.RULES.pairCooldown) return "cooldown";
    return null;
  }

  function view(state) {
    const u = user(state);
    const d = data(state);
    const today = state.currentDate;
    const rivals = Object.entries(d.rivals)
      .map(([id, rec]) => {
        const pid = Number(id);
        const m = d.meet[pid] || {};
        return {
          ...personOut(state, pid),
          level: rec.level,
          since: rec.since,
          nemesisSince: rec.nemesisSince || null,
          calm: rec.calm ? L.daysBetween(rec.calm, today) : null,
          why: reasons(state, d, pid),
          h2h: { w: m.w || 0, l: m.l || 0, sw: m.sw || 0, sl: m.sl || 0 },
          last: m.last || null,
          me: Math.round(score(u.id, pid)),
          him: Math.round(score(pid, u.id)),
          persona: L.personaOf(pid),
          blocked: blocked(state, d, pid),
        };
      })
      .sort((a, b) => (a.level === b.level ? a.me + a.him - (b.me + b.him) : a.level === "nemesis" ? -1 : 1));
    const open = d.ch.filter(isOpen).map((c) => {
      const other = otherOf(c, u.id);
      return {
        id: c.id,
        dir: c.to === u.id ? "in" : "out",
        other: personOut(state, other),
        level: levelOf(d, other),
        status: c.status,
        created: c.created,
        when: c.when || null,
        expires: c.expires || null,
        answerOn: c.answerOn || null,
        canSim: c.status === "scheduled" && !!c.when && c.when <= today,
        canPlay: c.status === "scheduled" && !!c.when && c.when <= today && liveStatus(state).ok,
        live: !!(c.live && state.pendingMatch === c.live.fixtureId),
        why: c.why,
        duels: c.duels || null,
      };
    });
    const played = d.ch
      .filter((c) => c.status === "played" && c.result)
      .slice(0, 8)
      .map((c) => {
        const other = otherOf(c, u.id);
        const mine = c.from === u.id ? c.result.score : [c.result.score[1], c.result.score[0]];
        return {
          id: c.id,
          other: personOut(state, other),
          won: c.result.winner === u.id,
          score: `${mine[0]}-${mine[1]}`,
          games: (c.result.games || []).map((g) => (c.from === u.id ? g : [g[1], g[0], g[2]])),
          date: c.result.date,
          auto: !!c.result.auto,
          level: c.result.level || null,
          reacted: c.reacted || null,
          canReact: !c.reacted && L.daysBetween(c.result.date, today) <= L.RULES.reactDays,
        };
      });
    const closed = d.ch
      .filter((c) => c.status === "declined" || c.status === "expired")
      .slice(0, 4)
      .map((c) => ({ id: c.id, other: personOut(state, otherOf(c, u.id)), status: c.status, by: c.by === u.id ? "me" : "them", snub: !!c.snub, date: c.closed }));
    return {
      today,
      liveFormat: liveFormat(d, null),
      user: { id: u.id, name: u.name },
      matchDay: userFixturesOn(state, today).some((f) => !f.played),
      rivals,
      ended: d.ended.slice(0, 3),
      open,
      played,
      closed,
      act: open.filter((c) => (c.dir === "in" && c.status === "pending") || c.canSim).length,
      ySocial: !!ctx.services.get("y-posts"),
    };
  }

  /** candidates for "challenge someone": rivals, people with a view of the user, recent opponents, big names */
  function candidates(state) {
    const u = user(state);
    const d = data(state);
    const seen = new Set();
    const out = [];
    const add = (pid, tag) => {
      if (seen.has(pid) || pid === u.id) return;
      const p = player(state, pid);
      if (!p || p.retired || p.isUser) return;
      seen.add(pid);
      out.push({ ...personOut(state, pid), tag, level: levelOf(d, pid), rel: Math.round(score(pid, u.id)), blocked: blocked(state, d, pid) });
    };
    for (const id of Object.keys(d.rivals)) add(Number(id), "rival");
    const rel = ctx.career
      .relations({ to: u.id })
      .filter((r) => /^\d+$/.test(r.from))
      .slice(0, 12);
    for (const r of rel) add(Number(r.from), Number(r.score) < 0 ? "hostile" : "friendly");
    const lastOpp = Object.entries(d.meet)
      .filter(([, m]) => m && m.last)
      .sort((a, b) => String(b[1].last.date).localeCompare(String(a[1].last.date)))
      .slice(0, 6);
    for (const [id] of lastOpp) add(Number(id), "met");
    const stars = (state.players || [])
      .filter((p) => p && !p.retired && !p.isUser && p.teamId != null && p.teamId >= 0 && p.teamId !== u.teamId)
      .sort((a, b) => (b.followers || 0) - (a.followers || 0))
      .slice(0, 6);
    for (const p of stars) add(p.id, "star");
    return out.slice(0, 14);
  }

  /** the little the home icon and the tab badge need (cheap: drawn with every snapshot) */
  function compact(state) {
    const u = user(state);
    const d = data(state);
    const today = state.currentDate;
    const open = d.ch.filter(isOpen).map((c) => {
      const other = otherOf(c, u.id);
      const p = player(state, other);
      return { id: c.id, dir: c.to === u.id ? "in" : "out", name: p ? p.name : "?", status: c.status, when: c.when || null, canSim: c.status === "scheduled" && !!c.when && c.when <= today, canPlay: c.status === "scheduled" && !!c.when && c.when <= today && liveStatus(state).ok, level: levelOf(d, other) };
    });
    const last = d.ch.find((c) => c.status === "played" && c.result);
    const lp = last ? player(state, otherOf(last, u.id)) : null;
    return {
      act: open.filter((c) => (c.dir === "in" && c.status === "pending") || c.canSim).length,
      open: open.slice(0, 3),
      rivals: Object.entries(d.rivals)
        .map(([id, rec]) => ({ id: Number(id), name: (player(state, Number(id)) || {}).name || "?", level: rec.level }))
        .sort((a, b) => (a.level === b.level ? 0 : a.level === "nemesis" ? -1 : 1))
        .slice(0, 4),
      last: last && lp ? { name: lp.name, won: last.result.winner === u.id, score: last.from === u.id ? `${last.result.score[0]}-${last.result.score[1]}` : `${last.result.score[1]}-${last.result.score[0]}` } : null,
    };
  }

  ctx.events.on("game:snapshot", ({ state, core }) => {
    if (!core || !isOurs(state)) return;
    safe("snapshot", () => {
      core.plugins[ctx.id] = compact(state);
    });
  });

  const current = () => {
    const state = ctx.game.state();
    if (!isOurs(state)) throw new Error("rivals:career");
    return state;
  };
  const saved = (r) => {
    if (r && r.ok) {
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
  ctx.actions.register("candidates", () => candidates(current()), READ);
  ctx.actions.register("challenge", (p) => {
    const state = current();
    return saved(create(state, { from: state.userPlayerId, to: Number(p && p.to), format: "1v1", via: "y" }));
  });
  ctx.actions.register("answer", (p) => saved(answer(current(), p && p.id, p && p.how, { post: true })));
  ctx.actions.register("sim", (p) => {
    const state = current();
    if (ctx.game.matchRunning()) return ERR("match");
    const d = data(state);
    const c = findCh(d, p && p.id);
    if (!c) return ERR("unknown");
    if (c.status !== "scheduled" || !c.when) return ERR("closed");
    if (c.when > state.currentDate) return ERR("early");
    return saved(play(state, d, c, { auto: false }));
  });
  ctx.actions.register("playRL", (p) => {
    const state = current();
    const d = data(state);
    const c = findCh(d, p && p.id);
    if (!c) return ERR("unknown");
    if (c.status !== "scheduled" || !c.when) return ERR("closed");
    if (c.when > state.currentDate) return ERR("early");
    return playLive(state, d, c, { bestOf: p && p.bestOf, minutes: p && p.minutes });
  });
  ctx.actions.register("react", (p) => {
    const state = current();
    const d = data(state);
    const c = findCh(d, p && p.id);
    if (!c) return ERR("unknown");
    return saved(react(state, d, c, String((p && p.how) || "")));
  });
  /** the match preview: is a rival in the other line-up? */
  ctx.actions.register(
    "preview",
    (p) => {
      const state = current();
      const d = data(state);
      const fx = (state.fixtures || []).find((f) => f && String(f.id) === String(p && p.fixtureId));
      if (!fx || setting("previewBadge", state) === false) return null;
      const opp = opponentsOf(state, fx).filter((id) => d.rivals[id]);
      if (!opp.length) return null;
      return {
        rivals: opp.map((id) => {
          const m = d.meet[id] || {};
          return { id, name: (player(state, id) || {}).name || "?", level: levelOf(d, id), h2h: { w: m.w || 0, l: m.l || 0 } };
        }),
        effect: { before: L.matchMind("before", opp.some((id) => levelOf(d, id) === "nemesis") ? "nemesis" : "rival", strength(state)) },
      };
    },
    READ
  );
  ctx.actions.register(
    "notes",
    () => {
      const state = ctx.game.state();
      if (!isOurs(state)) return [];
      return data(state).notes.filter((n) => !n.seen);
    },
    READ
  );
  ctx.actions.register(
    "seen",
    (p) => {
      const state = ctx.game.state();
      if (!isOurs(state)) return { ok: false };
      const ids = new Set(((p && p.ids) || []).map(Number));
      for (const n of data(state).notes) if (ids.has(n.id)) n.seen = true;
      return { ok: true };
    }
  );

  ctx.log.info("Rivalen & Herausforderungen ready");

  // for tests
  return { _internal: { data, view, check, create, answer, play, playLive, finishLive, purge, react, daily, scan, candidates } };
};
