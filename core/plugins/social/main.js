"use strict";

const L = require("./logic");
const T = require("./texts");
const G = require("./gamechat");

/**
 * Friends & messages (main process, player careers): the side panel's data (hold △ in the hub).
 *
 *  - Who the user knows: his team, everyone he follows or who follows him on Y, his ranked party and partners,
 *    everyone with an opinion of him (the shared relations: met in ranked, answered on Y, a rival ...), and everyone
 *    he wrote with. Grouped: party, friends, team, rivals, known (logic.groupOf).
 *  - Messages with every one of them: the user picks one of a few fitting messages (logic.presets), he answers by
 *    what he thinks of the user and his personality (logic.moodFor), and it counts (ctx.career.relate, small steps).
 *    "Up for 2s?", "Scrim?" and "1v1?" go through ranked and rivals: their rules, their answers.
 *  - Players write on their own: an invite to queue and a scrim offer (from ranked: answered right in the message),
 *    congratulations after a won series, a jab from a rival after a lost one, a team-mate on a match day, the new
 *    team-mates after a transfer, now and then a friend just says hello.
 *  - Everything open in one list (invites): ranked invites, scrim offers, 1v1 challenges, with yes and no.
 *
 * Messages keep keys, never texts (texts.js), so they show in the language the game has now.
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({
    version: 1,
    defaults: () => ({ threads: {}, seq: 0, day: { date: null, inbound: 0 }, done: {}, team: null, chals: {} }),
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
      ctx.log.error(`${what} failed:`, e);
      return fallback;
    }
  };
  const lang = () => {
    try {
      return L.langOf(ctx.game.language());
    } catch (e) {
      return "en";
    }
  };
  /** a text { de, en } in the game's language (ctx.t: other languages from the language packs) */
  const tr = (o, vars) => (typeof ctx.t === "function" ? ctx.t(o, vars) : L.fill(o[lang()] || o.en || "", vars || {}));
  const on = (state) => !!state && Array.isArray(state.players) && ctx.game.runsFor(state) && ctx.career.isPlayer(state) && setting("enabled") !== false;
  const playerOf = (state, id) => (id == null ? null : (state.players || []).find((p) => p && p.id === Number(id)) || null);
  const teamOf = (state, id) => (id == null || id < 0 ? null : (state.teams || []).find((t) => t && t.id === Number(id)) || null);
  const userOf = (state) => playerOf(state, state.userPlayerId);
  const score = (a, b) => Number(ctx.career.score(a, b)) || 0;
  const service = (name) => {
    try {
      return ctx.services.get(name);
    } catch (e) {
      return null;
    }
  };
  const data = (state) => {
    const d = store.get(state);
    if (!d.threads || typeof d.threads !== "object") d.threads = {};
    if (!d.done || typeof d.done !== "object") d.done = {};
    if (!d.chals || typeof d.chals !== "object") d.chals = {};
    if (!d.day || typeof d.day !== "object") d.day = { date: null, inbound: 0 };
    return d;
  };
  const addDays = (date, n) => {
    const t = Date.parse(date + "T00:00:00Z") + n * 86400000;
    return new Date(t).toISOString().slice(0, 10);
  };
  const WEEKDAY = { de: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"], en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] };
  /** a day as "Mi 25.02." / "Wed 25 Feb" (today and tomorrow by name) */
  function dayName(state, date) {
    if (!date) return "";
    const l = lang();
    if (date === state.currentDate) return tr({ de: "heute", en: "today" });
    if (date === addDays(state.currentDate, 1)) return tr({ de: "morgen", en: "tomorrow" });
    const d = new Date(date + "T00:00:00Z");
    const wd = WEEKDAY[l][d.getUTCDay()];
    if (l === "de") return `${wd} ${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}.`;
    return `${wd} ${d.getUTCDate()} ${d.toLocaleString("en-GB", { month: "short", timeZone: "UTC" })}`;
  }
  const modeName = (m) => (Number(m) === 3 ? "3v3" : Number(m) === 1 ? "1v1" : "2v2");
  const say = (x, vars) => (x && typeof x === "object" && !Array.isArray(x) ? tr(x, vars || {}) : String(x || ""));
  /** a message of a conversation as text, in the game's language */
  const msgText = (m) => L.messageText(m, lang(), tr);

  // ------------------------------------------------------------------ who the user knows

  /** Y: the user's follows and followers (player keys "p<id>") */
  function yOf(state) {
    const so = state.social || {};
    const follows = new Set((Array.isArray(so.follows) ? so.follows : []).map(String));
    const followers = new Set((Array.isArray(so.followedBy) ? so.followedBy : []).map((x) => String(x && typeof x === "object" ? x.key : x)));
    return { follows, followers };
  }

  /** a friend of the Road to Pro Discord is written to there, until a real club signs him */
  const discordOnly = (state, p) => !!p.rlcDiscordFriend && (!(p.teamId >= 0) || !!teamOf(state, p.teamId)?.rlcFreeAgent);

  /** the player of a friend who lives in this career (plugin "together") */
  const isReal = (pid) => {
    const tg = service("together");
    return !!(tg && typeof tg.people === "function" && safe("the people here", () => tg.people(), new Set()).has(Number(pid)));
  };

  /** everyone the user knows: Map(pid -> why) */
  function knownIds(state, d) {
    const u = userOf(state);
    const ids = new Map();
    if (!u) return ids;
    const add = (pid, k) => {
      const id = Number(pid);
      if (!Number.isFinite(id) || id === u.id) return;
      const p = playerOf(state, id);
      if (!p || p.retired || discordOnly(state, p)) return;
      if (isReal(id)) return; // somebody real speaks for themselves (the career together has their chat)
      const o = ids.get(id) || {};
      o[k] = true;
      ids.set(id, o);
    };
    if (u.teamId != null && u.teamId >= 0) for (const p of state.players) if (p && p.teamId === u.teamId) add(p.id, "team");
    const y = yOf(state);
    for (const k of y.follows) if (/^p\d+$/.test(k)) add(k.slice(1), "iFollow");
    for (const k of y.followers) if (/^p\d+$/.test(k)) add(k.slice(1), "followsMe");
    for (const r of ctx.career.relations({ to: u.id })) if (/^\d+$/.test(String(r.from)) && r.score) add(r.from, "rel");
    for (const r of ctx.career.relations({ from: u.id })) if (/^\d+$/.test(String(r.to)) && r.score) add(r.to, "rel");
    const rk = service("ranked");
    if (rk) {
      for (const x of safe("ranked pals", () => rk.pals() || [], [])) add(x.id, "pal");
      const party = safe("ranked party", () => rk.party(), null);
      if (party && Array.isArray(party.mates)) for (const m of party.mates) add(m.id, "party");
      for (const x of safe("ranked invites", () => rk.invites() || [], [])) add(x.pid, "invite");
    }
    for (const id of Object.keys(d.threads)) add(id, "thread");
    return ids;
  }

  /** the last official series of a team within `days` days: { won, opp, date, fixture } or null */
  function lastSeries(state, teamId, days) {
    if (teamId == null || teamId < 0) return null;
    let best = null;
    for (const f of state.fixtures || []) {
      if (!f || !f.played || f.rlcRanked || f.rlcRoadCup || f.rlcSixMans || f.rlcTrial || (f.homeId !== teamId && f.awayId !== teamId)) continue;
      if (L.daysBetween(f.date, state.currentDate) > days || f.date > state.currentDate) continue;
      if (!best || f.date > best.date || (f.date === best.date && f.id > best.id)) best = f;
    }
    if (!best) return null;
    const home = best.homeId === teamId;
    const mine = home ? best.homeWins : best.awayWins;
    const theirs = home ? best.awayWins : best.homeWins;
    const opp = teamOf(state, home ? best.awayId : best.homeId);
    return { won: mine > theirs, opp: opp ? opp.name : "?", oppId: opp ? opp.id : null, date: best.date, fixture: best };
  }

  /** the next official match of a team today (not played yet), or null */
  function matchToday(state, teamId) {
    if (teamId == null || teamId < 0) return null;
    const f = (state.fixtures || []).find((x) => x && !x.played && !x.rlcRanked && !x.rlcRoadCup && !x.rlcSixMans && !x.rlcTrial && x.date === state.currentDate && (x.homeId === teamId || x.awayId === teamId));
    if (!f) return null;
    const opp = teamOf(state, f.homeId === teamId ? f.awayId : f.homeId);
    return { fixture: f, opp: opp ? opp.name : "?" };
  }

  /** what he is up to, in one line */
  function statusOf(state, p, why, rank) {
    if (why.party) return tr({ de: "In deiner Party", en: "In your party" });
    const m = matchToday(state, p.teamId);
    if (m) return tr({ de: "Heute: Match gegen {opp}", en: "Today: match vs {opp}" }, { opp: m.opp });
    const c = safe("condition", () => ctx.career.peekCondition(p), null);
    if (c && c.fatigue >= 80) return tr({ de: "Erschöpft", en: "Exhausted" });
    if (p.teamId === -1) return tr({ de: "Free Agent", en: "Free agent" });
    if (rank) return `Ranked 2v2 · ${say(rank)}`;
    const t = teamOf(state, p.teamId);
    return t ? t.name : "";
  }

  /** one person for the window */
  function personOf(state, d, pid, why) {
    const u = userOf(state);
    const p = playerOf(state, pid);
    if (!u || !p || discordOnly(state, p)) return null;
    const t = teamOf(state, p.teamId);
    const him = Math.round(score(p.id, u.id));
    const me = Math.round(score(u.id, p.id));
    const y = yOf(state);
    const iFollow = y.follows.has("p" + p.id);
    const followsMe = y.followers.has("p" + p.id);
    const rk = service("ranked");
    const pal = rk ? safe("pals", () => (rk.pals() || []).find((x) => x.id === p.id) || null, null) : null;
    const rank = rk ? safe("rank", () => rk.of(p.id, 2), null) : null;
    const rv = service("rivals");
    const rivalry = rv ? safe("rivalry", () => rv.rivalry(p.id), null) : null;
    const th = d.threads[p.id];
    const last = th && th.m.length ? th.m[th.m.length - 1] : null;
    const out = {
      id: p.id,
      displayName: service("clan-tag")?.name(state,p.id,p.name),
      name: p.name,
      org: t ? t.abbrev || t.name : null,
      orgName: t ? t.name : null,
      fa: p.teamId === -1,
      rating: Number(p.rating) || 0,
      followers: Number(p.followers) || 0,
      team: !!why.team,
      party: !!why.party,
      iFollow,
      followsMe,
      mutual: iFollow && followsMe,
      pal: pal ? { g: pal.g, w: pal.w, l: pal.l, sessions: pal.sessions } : null,
      sessions: pal ? pal.sessions || 0 : 0,
      rival: rivalry ? rivalry.level || "rival" : null,
      him,
      me,
      chem: Math.round((him + me) / 2),
      rank: rank && rank.rank ? say(rank.rank) : null,
      status: statusOf(state, p, why, rank && rank.rank),
      unread: th ? th.unread || 0 : 0,
      last: th ? th.last || null : null,
      preview: last ? previewOf(last) : null,
    };
    out.group = L.groupOf(out);
    return out;
  }

  /** a message's first line for a list */
  function previewOf(m) {
    const text = msgText(m);
    return { by: m.by, text: text.length > 90 ? text.slice(0, 89) + "…" : text, date: m.date };
  }

  /** the friends list: { groups: { party: [...], friends: [...], ... }, count } */
  function people(state, d) {
    const list = [];
    for (const [id, why] of knownIds(state, d)) {
      const p = personOf(state, d, id, why);
      if (p) list.push(p);
    }
    const groups = {};
    for (const g of L.GROUPS) groups[g] = [];
    for (const p of list) groups[p.group].push(p);
    for (const g of L.GROUPS) groups[g].sort(L.byCloseness);
    groups.known = groups.known.slice(0, 60);
    return { groups, count: list.length };
  }

  // ------------------------------------------------------------------ conversations

  /**
   * A conversation: m (messages), unread, last (sort key), used (what the user sent when), sent (today's count),
   * lines (every line said in it: id -> date, so no text comes twice within LIMIT.lines days, longer than the
   * kept messages) and got (what he wrote on his own when: kind -> date, day: the last day he did).
   */
  function threadOf(d, pid) {
    const id = String(Number(pid));
    if (!d.threads[id]) d.threads[id] = { m: [], unread: 0, last: null, used: {}, sent: { date: null, n: 0 }, lines: {}, got: {} };
    const th = d.threads[id];
    if (!Array.isArray(th.m)) th.m = [];
    if (!th.used || typeof th.used !== "object") th.used = {};
    if (!th.sent || typeof th.sent !== "object") th.sent = { date: null, n: 0 };
    // conversations from before the memory: it starts with what they hold
    if (!th.lines || typeof th.lines !== "object") th.lines = L.linesFrom(th.m, L.entryOf);
    if (!th.got || typeof th.got !== "object") th.got = gotFrom(th.m);
    return th;
  }

  /** what he wrote on his own (kind -> last date), from the messages of a conversation from before `got` */
  function gotFrom(msgs) {
    const got = {};
    for (const m of msgs) {
      if (!m || m.by !== "them" || String(m.key || "").includes(":") || !T.WRITE[m.key]) continue;
      if (!got[m.key] || m.date > got[m.key]) got[m.key] = m.date;
    }
    return got;
  }

  /** a message into a conversation: { by: "me"|"them"|"note", key, v, vars, act } */
  function push(state, d, pid, msg) {
    const th = threadOf(d, pid);
    const m = { id: ++d.seq, date: state.currentDate, ...msg };
    th.m.push(m);
    th.m = L.trim(th.m);
    th.last = state.currentDate + ":" + String(m.id).padStart(8, "0");
    if (m.by === "them") th.unread = (th.unread || 0) + 1;
    const id = m.by === "me" || m.by === "them" ? L.lineId(m.by, L.entryOf(m), m.v) : "";
    if (id) th.lines[id] = state.currentDate;
    L.pruneLines(th.lines, state.currentDate);
    L.pruneThreads(d.threads);
    return m;
  }

  /**
   * The variant of a text for a conversation: one it has not had for a long time (logic.pickLine), the same pick
   * for the same seed. must: an answer or an invite that has to come (the line used longest ago when nothing is
   * fresh); without it -1 when nothing is fresh (the message is not written).
   */
  function line(state, d, pid, by, entry, seed, must) {
    // only read: a card looked at must not open an empty conversation (it would count as "known")
    const lines = d.threads[String(Number(pid))] ? threadOf(d, pid).lines : {};
    const n = Math.floor(ctx.career.rand(`social:line:${seed}`)() * 1e9);
    return L.pickLine({ by, entry, lines, today: state.currentDate, seed: n, must: must !== false });
  }
  /** the variant of what the user sends: the button shows the very text that is sent (same seed in view and send) */
  const myLine = (state, d, pid, key) => line(state, d, pid, "me", T.SAY[key].text, `me:${pid}:${key}:${state.currentDate}`, true);

  /** what has happened lately between them (for "GG", "Congrats", "Chin up") */
  function recentFor(state, u, p) {
    const out = { gg: false, won: null, lost: null };
    const theirs = lastSeries(state, p.teamId, 3);
    if (theirs && p.teamId !== u.teamId) {
      if (theirs.oppId === u.teamId) out.gg = true;
      else if (theirs.won) out.won = theirs.opp;
      else out.lost = theirs.opp;
    }
    // a ranked evening together in the last three days
    const since = addDays(state.currentDate, -3);
    const mem = safe("memory", () => ctx.career.memory({ type: ["ranked:party"], player: p.id, since, limit: 3 }) || [], []);
    if (mem.some((e) => Array.isArray(e.players) && e.players.includes(u.id))) out.gg = true;
    return out;
  }

  /** the conversation for the window: the person, the messages as text, what the user can write now */
  function threadView(state, d, pid) {
    const u = userOf(state);
    const p = playerOf(state, pid);
    if (!u || !p || discordOnly(state, p)) return null;
    const why = knownIds(state, d).get(p.id) || {};
    const person = personOf(state, d, p.id, why);
    const th = d.threads[p.id] ? threadOf(d, p.id) : { m: [], used: {}, sent: {} };
    const l = lang();
    const messages = th.m.map((m) => ({
      id: m.id,
      by: m.by,
      date: m.date,
      day: dayName(state, m.date),
      text: msgText(m),
      act: m.act ? actView(state, m.act) : null,
    }));
    const lastThem = [...th.m].reverse().find((m) => m.by !== "note");
    const sentToday = th.sent && th.sent.date === state.currentDate ? th.sent.n : 0;
    const rk = service("ranked");
    const rv = service("rivals");
    const party = rk ? safe("partyStatus", () => rk.partyStatus(p.id), null) : null;
    const canScrim = rk ? !!safe("canScrim", () => rk.canScrim(p.id), false) : false;
    const canChallenge = !!rv && !safe("rivals open", () => rv.open() || [], []).some((c) => c.from === p.id || c.to === p.id);
    const keys = L.presets({
      today: state.currentDate,
      lastThem: lastThem && lastThem.by === "them" ? String(lastThem.key).split(":")[0] : null,
      him: person.him,
      followsMe: person.followsMe,
      rival: !!person.rival,
      recent: recentFor(state, u, p),
      party,
      canScrim,
      canChallenge,
      sentToday,
      used: th.used,
    });
    const presets = keys.map((k) => ({
      key: k,
      label: say(T.SAY[k].label),
      hint: say(T.SAY[k].hint),
      text: L.textOf(T.SAY[k].text, l, myLine(state, d, p.id, k), sayVars(state, u, p, k), tr),
      kind: /^(duo|trio|scrim|challenge)$/.test(k) ? "play" : k === "trash" ? "bad" : k.startsWith("re.") ? "reply" : "talk",
    }));
    return { person, messages, presets, limit: sentToday >= L.LIMIT.perDay, faceName: p.name };
  }

  /** the placeholders of what the user writes */
  function sayVars(state, u, p, key) {
    const r = recentFor(state, u, p);
    return { name: p.name, me: u.name, opp: key === "congrats" ? r.won : key === "chin" ? r.lost : "" };
  }

  /** an invite or offer in a message, as it stands now: { kind, state: "open"|"yes"|"no"|"gone", ... } */
  function actView(state, act) {
    const rk = service("ranked");
    if (act.kind === "party") {
      const open = rk ? (safe("invites", () => rk.invites(), []) || []).some((x) => x.pid === act.pid) : false;
      return { kind: "party", pid: act.pid, mode: act.mode, modeName: modeName(act.mode), state: act.state || (open ? "open" : "gone") };
    }
    if (act.kind === "scrim") {
      const s = rk ? safe("scrims", () => rk.scrims(), { offers: [] }) : { offers: [] };
      const open = (s.offers || []).some((o) => o.id === act.id);
      return { kind: "scrim", id: act.id, state: act.state || (open ? "open" : "gone"), day: dayName(state, act.date), mode: modeName(act.mode), bo: `Bo${act.bestOf}` };
    }
    return null;
  }

  /** a social message gets its answer (he answers right away; the window shows him typing first) */
  function answerSocial(state, d, u, p, key) {
    const him = score(p.id, u.id);
    const persona = L.personaOf(p.id);
    const mood = L.moodFor(key, him, persona);
    const entry = T.ANSWER[key] && T.ANSWER[key][mood];
    if (entry) push(state, d, p.id, { by: "them", key: `${key}:${mood}`, v: line(state, d, p.id, "them", entry, `${key}:${mood}:${p.id}:${d.seq}`) });
    const delta = L.effectOf(key, mood);
    if (delta && setting("effects") !== false) ctx.career.relate(p.id, u.id, delta, `messages: ${key}${mood === "yes" || mood === "no" ? " " + mood : ""}`);
    return mood;
  }

  /** the user writes (q: { pid, key }) */
  function send(state, q) {
    if (!on(state)) return { ok: false, error: "career" };
    if (ctx.game.matchRunning()) return { ok: false, error: "match" };
    const d = data(state);
    const u = userOf(state);
    const p = playerOf(state, q && q.pid);
    const key = String((q && q.key) || "");
    if (!u || !p || p.id === u.id) return { ok: false, error: "player" };
    const view = threadView(state, d, p.id);
    if (!view || !view.presets.some((x) => x.key === key)) return { ok: false, error: view && view.limit ? "spam" : "gone" };
    const th = threadOf(d, p.id);
    th.sent = th.sent && th.sent.date === state.currentDate ? th.sent : { date: state.currentDate, n: 0 };
    th.sent.n++;
    th.used[key] = state.currentDate;
    th.unread = 0;
    const vars = sayVars(state, u, p, key);
    push(state, d, p.id, { by: "me", key, v: myLine(state, d, p.id, key), vars });
    const rk = service("ranked");
    const rv = service("rivals");
    let result = { ok: true };
    if (key === "duo" || key === "trio") {
      const mode = key === "trio" ? 3 : 2;
      const r = rk ? rk.invite(p.id, mode) : { ok: false, error: "error" };
      if (!r || !r.ok) {
        push(state, d, p.id, { by: "note", key: "error", vars: { why: (r && r.error) || "error" } });
        result = { ok: true, failed: (r && r.error) || "error" };
      } else if (r.yes) {
        push(state, d, p.id, { by: "them", key: "duo:yes", v: line(state, d, p.id, "them", T.ANSWER.duo.yes, `duoyes:${p.id}:${d.seq}`) });
        push(state, d, p.id, { by: "note", key: "party", vars: { name: p.name, mode: modeName(mode) } });
        result = { ok: true, party: true };
      } else {
        const why = L.partyNo(r.why);
        push(state, d, p.id, { by: "them", key: `duo:${why}`, v: line(state, d, p.id, "them", T.ANSWER.duo[why], `duo${why}:${p.id}:${d.seq}`) });
        result = { ok: true, no: why };
      }
    } else if (key === "scrim") {
      const r = rk ? rk.askScrim(p.id, 3, 3) : { ok: false, error: "error" };
      if (!r || !r.ok) {
        push(state, d, p.id, { by: "note", key: "error", vars: { why: (r && r.error) || "error" } });
        result = { ok: true, failed: (r && r.error) || "error" };
      } else if (r.yes) {
        const s = r.scrim || {};
        const vars2 = { day: dayName(state, s.date), mode: modeName(s.mode), bo: `Bo${s.bestOf}` };
        push(state, d, p.id, { by: "them", key: "scrim:yes", v: line(state, d, p.id, "them", T.ANSWER.scrim.yes, `scrimyes:${p.id}:${d.seq}`), vars: vars2 });
        push(state, d, p.id, { by: "note", key: "scrim", vars: vars2 });
        result = { ok: true, scrim: true };
      } else {
        const why = r.why === "rel" ? "rel" : r.why === "busy" ? "busy" : "no";
        push(state, d, p.id, { by: "them", key: `scrim:${why}`, v: line(state, d, p.id, "them", T.ANSWER.scrim[why], `scrim${why}:${p.id}:${d.seq}`) });
        result = { ok: true, no: why };
      }
    } else if (key === "challenge") {
      const r = rv ? rv.challenge({ from: u.id, to: p.id, format: "1v1", via: "dm" }) : { ok: false, error: "error" };
      if (!r || !r.ok) {
        push(state, d, p.id, { by: "note", key: "error", vars: { why: (r && r.error) || "error" } });
        result = { ok: true, failed: (r && r.error) || "error" };
      } else {
        d.chals[String(r.id)] = { pid: p.id, state: "sent" };
        push(state, d, p.id, { by: "them", key: "challenge:sent", v: line(state, d, p.id, "them", T.ANSWER.challenge.sent, `chsent:${p.id}:${d.seq}`) });
        push(state, d, p.id, { by: "note", key: "challenge" });
        result = { ok: true, challenge: true };
      }
    } else {
      result = { ok: true, mood: answerSocial(state, d, u, p, key) };
    }
    th.unread = 0;
    return { ...result, thread: threadView(state, d, p.id) };
  }

  /** an invite in a message or in the list answered (q: { kind: "party"|"scrim"|"challenge", pid, id, mode, yes }) */
  function answer(state, q) {
    if (!on(state)) return { ok: false, error: "career" };
    if (ctx.game.matchRunning()) return { ok: false, error: "match" };
    const d = data(state);
    const u = userOf(state);
    const rk = service("ranked");
    const rv = service("rivals");
    const yes = !!(q && q.yes);
    const kind = q && q.kind;
    if (kind === "clan") return service("clan-tag")?.answer(state,q) || {ok:false};
    if (kind === "party") {
      const pid = Number(q.pid);
      const p = playerOf(state, pid);
      if (!rk || !p) return { ok: false, error: "gone" };
      const inv = (rk.invites() || []).find((x) => x.pid === pid);
      if (!inv) return { ok: false, error: "gone" };
      const r = yes ? rk.invite(pid, inv.mode) : rk.declineInvite(pid);
      if (!r || !r.ok) return r || { ok: false, error: "error" };
      markAct(d, (a) => a.kind === "party" && a.pid === pid, yes && r.yes ? "yes" : "no");
      if (yes && r.yes) push(state, d, pid, { by: "note", key: "party", vars: { name: p.name, mode: modeName(inv.mode) } });
      else push(state, d, pid, { by: "note", key: yes ? "partyNo" : "declined", vars: { name: p.name } });
      return { ok: true, yes: yes && !!r.yes, name: p.name, thread: threadView(state, d, pid) };
    }
    if (kind === "scrim") {
      if (!rk) return { ok: false, error: "gone" };
      const offer = (rk.scrims().offers || []).find((o) => o.id === Number(q.id));
      if (!offer) return { ok: false, error: "gone" };
      const r = rk.answerScrim(offer.id, yes);
      if (!r || !r.ok) return r || { ok: false, error: "error" };
      markAct(d, (a) => a.kind === "scrim" && a.id === offer.id, yes ? "yes" : "no");
      const vars = { day: dayName(state, offer.date), mode: modeName(offer.mode), bo: `Bo${offer.bestOf}` };
      push(state, d, offer.from, { by: "note", key: yes ? "scrim" : "scrimNo", vars });
      return { ok: true, yes, name: offer.name, thread: threadView(state, d, offer.from) };
    }
    if (kind === "challenge") {
      if (!rv) return { ok: false, error: "gone" };
      const r = rv.answer(Number(q.id), yes ? "accept" : "decline", {});
      return r && r.ok ? { ok: true, yes, when: r.when ? dayName(state, r.when) : null } : r || { ok: false, error: "error" };
    }
    return { ok: false, error: "kind" };
  }

  function markAct(d, match, st) {
    for (const th of Object.values(d.threads)) for (const m of th.m || []) if (m.act && match(m.act) && !m.act.state) m.act.state = st;
  }

  /** read a conversation */
  function read(state, pid) {
    const d = data(state);
    const th = d.threads[Number(pid)];
    if (th) th.unread = 0;
    return { ok: true };
  }

  /**
   * "Mark all as read" (players asked for it: after a week of skipping days twenty messages wait, and not every one
   * wants an answer). what: "mail" (the inbox), "messages" (every chat: players, your staff, coach and agent, the
   * creators' DMs), "y" (mentions waiting for an answer and new followers) or "all". A Y mention marked read leaves
   * "Waiting for your answer" (post.skipped) but can still be answered on Y itself. Nothing is deleted.
   * @param {any} state @param {string} what
   */
  function readAll(state, what) {
    const all = what === "all";
    const n = { mail: 0, messages: 0, y: 0 };
    if (all || what === "mail") {
      for (const m of Array.isArray(state.inbox) ? state.inbox : []) {
        if (m && m.unread) {
          m.unread = false;
          n.mail++;
        }
      }
    }
    if (all || what === "messages") {
      const d = data(state);
      for (const th of Object.values(d.threads)) {
        if (th && th.unread) {
          n.messages += Number(th.unread) || 1;
          th.unread = 0;
        }
      }
      // your own staff (plugin player-staff)
      const staff = service("player-staff");
      if (staff && typeof staff.read === "function") for (const role of ["coach", "mental", "physio", "analyst", "social"]) safe("staff read", () => staff.read(role, state), null);
      // the game's coach and agent chat: its unread counters (the conversations stay as they are)
      const cc = state.careerChat;
      if (cc && typeof cc === "object") {
        n.messages += G.markRead(cc);
        for (const th of Object.values(cc.threads || {})) n.messages += G.markRead(th);
      }
      // the creators' DMs on Y (the game reads dm.unread when it is set)
      for (const dm of (state.social && Array.isArray(state.social.dms) ? state.social.dms : [])) {
        if (dm && typeof dm === "object" && dm.unread !== false) {
          if (dm.unread) n.messages++;
          dm.unread = false;
        }
      }
    }
    if (all || what === "y") {
      const me = state.userPlayerId;
      for (const p of (state.social && Array.isArray(state.social.posts) ? state.social.posts : [])) {
        if (!p || p.mine || p.answered || p.targetId == null || p.targetId !== me) continue;
        if (!(p.mention || p.tone === "callout")) continue;
        if (!p.seen || !p.skipped) n.y++;
        p.seen = true;
        p.skipped = true;
      }
      for (const f of (state.social && Array.isArray(state.social.followedBy) ? state.social.followedBy : [])) {
        if (f && typeof f === "object" && !f.seen) {
          f.seen = true;
          n.y++;
        }
      }
    }
    return { ok: true, read: n };
  }

  // ------------------------------------------------------------------ the game's own chats in the panel

  // Coach and agent (the game's careerChat) and the creators' DMs (the game's Y: state.social.dms) open in the panel
  // like every other conversation. Their messages are read from the game's data every time (no copy here); a
  // creator gets the user's message and the answer written into the game's DM, in the shape of its own messages,
  // so the game's Y chat shows the same. What this plugin keeps for a creator is only the anti-repeat memory
  // (sent today, kinds used, lines used), never a message.

  const GAME_WHO = { coach: "manager", agent: "agent" };
  const dmsOf = (state) => (state.social && Array.isArray(state.social.dms) ? state.social.dms : []);
  const dmOf = (state, cid) => dmsOf(state).find((x) => x && typeof x === "object" && String(x.cid) === String(cid)) || null;
  const dmMsgs = (dm) => (dm && Array.isArray(dm.msgs) ? dm.msgs : dm && Array.isArray(dm.messages) ? dm.messages : null);
  function creatorName(state, cid) {
    const list = state.social && Array.isArray(state.social.creators) ? state.social.creators : [];
    const c = list.find((x) => x && String(x.id) === String(cid));
    if (c && c.name) return String(c.name);
    const f = safe("creatorById", () => {
      const g = ctx.game.get && ctx.game.get("league", "creatorById");
      return typeof g === "function" ? g(state, cid) : null;
    }, null);
    return f && f.name ? String(f.name) : tr({ de: "Creator", en: "Creator" });
  }
  /** a deal that is still open (the game's dm.stage) */
  const dealOpen = (dm) => !!(dm && dm.stage) && !/done|clos|declin|reject|expir|sign|accept|end|over|cancel/i.test(String(dm.stage));
  /** this plugin's anti-repeat memory for a creator: sent today, kinds used, lines used */
  function creatorMemo(d, cid) {
    if (!d.creators || typeof d.creators !== "object") d.creators = {};
    const id = String(cid);
    if (!d.creators[id] || typeof d.creators[id] !== "object") d.creators[id] = { sent: { date: null, n: 0 }, used: {}, lines: {} };
    const m = d.creators[id];
    if (!m.sent || typeof m.sent !== "object") m.sent = { date: null, n: 0 };
    if (!m.used || typeof m.used !== "object") m.used = {};
    if (!m.lines || typeof m.lines !== "object") m.lines = {};
    return m;
  }
  const creatorSeed = (state, cid, key) => Math.floor(ctx.career.rand(`social:creator:${cid}:${key}:${state.currentDate}`)() * 1e9);
  /** the variant of what the user sends to a creator: fresh for this DM; the button shows the very text that is sent */
  const creatorLine = (state, memo, cid, key) => L.pickLine({ by: "me", entry: T.CREATOR.say[key].text, lines: memo.lines, today: state.currentDate, seed: creatorSeed(state, cid, key), must: true });

  /**
   * One of the game's own chats as the panel shows it: { kind, id, person, messages, unread, presets, limit, game }.
   * kind: "coach" | "agent" | "creator" (id: the creator's cid). presets only for creators (coach and agent answer
   * with the game's own buttons, which the window lifts from the game's chat).
   */
  function gameChat(state, kind, id) {
    const msgsView = (list) => G.normalize(list).map((m) => ({ by: m.by, text: m.text, date: m.date, day: dayName(state, m.date) }));
    if (kind === "coach" || kind === "agent") {
      const th = G.careerThread(state.careerChat, GAME_WHO[kind]);
      if (!th) return { ok: false, error: "gone" };
      const name = th.name || (kind === "coach" ? tr({ de: "Trainer", en: "Coach" }) : tr({ de: "Berater", en: "Agent" }));
      return { ok: true, kind, id: GAME_WHO[kind], person: { name, role: kind === "coach" ? tr({ de: "Trainer", en: "Coach" }) : tr({ de: "Berater", en: "Agent" }) }, messages: msgsView(th.messages), unread: th.unread, pending: !!th.pending, presets: [], limit: false };
    }
    if (kind !== "creator") return { ok: false, error: "kind" };
    const dm = dmOf(state, id);
    if (!dm) return { ok: false, error: "gone" };
    const raw = dmMsgs(dm) || [];
    const d = data(state);
    const memo = d.creators && d.creators[String(id)] ? creatorMemo(d, id) : { sent: { date: null, n: 0 }, used: {}, lines: {} };
    const sentToday = memo.sent.date === state.currentDate ? Number(memo.sent.n) || 0 : 0;
    const last = G.normalize(raw).filter((m) => m.by !== "note").pop();
    // a message is written only in the shape of the DM's own messages: without one to learn from, nothing to pick
    const writable = !!G.mirror(raw, "me", "x", state.currentDate);
    const keys = writable ? L.creatorPresets({ today: state.currentDate, lastThem: !!last && last.by === "them", deal: dealOpen(dm), sentToday, used: memo.used }) : [];
    const presets = keys.map((k) => {
      const s = T.CREATOR.say[k];
      return { key: k, kind: "talk", label: tr(s.label), hint: tr(s.hint), text: L.textOf(s.text, lang(), creatorLine(state, memo, id, k), {}, tr) };
    });
    const unread = Number(dm.unread) || (dm.unread === true ? 1 : 0);
    return { ok: true, kind, id: dm.cid, person: { name: creatorName(state, dm.cid), role: tr({ de: "Creator", en: "Creator" }), stage: dm.stage || null }, messages: msgsView(raw), unread, deal: dealOpen(dm), presets, limit: writable && sentToday >= L.LIMIT.creatorPerDay, writable };
  }

  /** a chat of the game read: its own unread counters (nothing else changes) */
  function gameRead(state, kind, id) {
    let n = 0;
    if (kind === "coach" || kind === "agent") {
      const th = G.careerThread(state.careerChat, GAME_WHO[kind]);
      if (!th) return { ok: false, error: "gone" };
      n += G.markRead(th.thread);
      if (th.holder) n += G.markRead(th.holder, /^agentUnread$/);
    } else if (kind === "creator") {
      const dm = dmOf(state, id);
      if (!dm) return { ok: false, error: "gone" };
      if (dm.unread) n++;
      if (dm.unread !== undefined || n) dm.unread = false;
    } else return { ok: false, error: "kind" };
    return { ok: true, read: n };
  }

  /**
   * The user writes to a creator in the panel: his message and the creator's short answer go into the game's DM
   * (in the shape of its own messages), so the game's Y chat shows the same conversation. One a day per creator, a
   * kind again only after a pause, no line twice within the line window (logic.pickLine).
   */
  function creatorSay(state, q) {
    const cid = q && q.cid;
    const key = q && String(q.key || "");
    const dm = dmOf(state, cid);
    if (!dm) return { ok: false, error: "gone" };
    const raw = dmMsgs(dm);
    const view = gameChat(state, "creator", cid);
    if (!view.ok) return view;
    if (view.limit) return { ok: false, error: "spam" };
    const pick = view.presets.find((p) => p.key === key);
    if (!pick || !raw) return { ok: false, error: "gone" };
    const d = data(state);
    const memo = creatorMemo(d, cid);
    const today = state.currentDate;
    const mine = G.mirror(raw, "me", pick.text, today);
    if (!mine) return { ok: false, error: "gone" };
    raw.push(mine);
    const v = creatorLine(state, memo, cid, key);
    memo.lines[L.lineId("me", T.CREATOR.say[key].text, v)] = today;
    // the creator answers when a fresh line is left (rather quiet than the same again)
    const entry = T.CREATOR.answer[key];
    const av = L.pickLine({ by: "them", entry, lines: memo.lines, today, seed: creatorSeed(state, cid, "answer:" + key), must: false });
    if (av >= 0) {
      const back = G.mirror(raw, "them", L.textOf(entry, lang(), av, {}, tr), today, creatorName(state, dm.cid));
      if (back) {
        raw.push(back);
        memo.lines[L.lineId("them", entry, av)] = today;
      }
    }
    memo.used[key] = today;
    memo.sent = { date: today, n: (memo.sent.date === today ? Number(memo.sent.n) || 0 : 0) + 1 };
    L.pruneLines(memo.lines, today);
    // the user just wrote: the DM is read
    if (dm.unread) dm.unread = false;
    return { ok: true, chat: gameChat(state, "creator", cid) };
  }

  // ------------------------------------------------------------------ what players write on their own

  /** ranked invites and scrim offers come as messages too, with the answer right in them (once each) */
  function syncOffers(state, d) {
    const rk = service("ranked");
    if (!rk) return 0;
    let n = 0;
    for (const inv of safe("invites", () => rk.invites() || [], [])) {
      const target = playerOf(state, inv.pid);
      if (target && (discordOnly(state, target) || isReal(inv.pid))) continue;
      const k = `inv:${inv.pid}:${inv.at || inv.until}` + (inv.why === "quick" ? ":quick" : "");
      if (d.done[k]) continue;
      d.done[k] = state.currentDate;
      const kind = inv.why === "again" ? "again" : "invite";
      // his invite from before, never answered: the new one takes its place (one waiting invite per player, not
      // one more message every time ranked renews it)
      const th = threadOf(d, inv.pid);
      const before = th.m.findIndex((m) => m.by === "them" && m.act && m.act.kind === "party" && m.act.pid === inv.pid && !m.act.state);
      let v = -1;
      if (before >= 0) {
        const old = th.m[before];
        if (old.key === kind) v = old.v;
        th.m.splice(before, 1);
        th.unread = Math.max(0, (th.unread || 0) - 1);
      }
      if (v < 0) v = line(state, d, inv.pid, "them", T.WRITE[kind], k);
      push(state, d, inv.pid, { by: "them", key: kind, v, vars: { mode: modeName(inv.mode) }, act: { kind: "party", pid: inv.pid, mode: inv.mode } });
      n++;
    }
    const sc = safe("scrims", () => rk.scrims(), { offers: [] }) || { offers: [] };
    for (const o of sc.offers || []) {
      const target = playerOf(state, o.from);
      if (target && (discordOnly(state, target) || isReal(o.from))) continue;
      const k = `scrim:${o.id}`;
      if (d.done[k]) continue;
      d.done[k] = state.currentDate;
      push(state, d, o.from, {
        by: "them",
        key: "scrim",
        v: line(state, d, o.from, "them", T.WRITE.scrim, k),
        vars: { day: dayName(state, o.date), mode: modeName(o.mode), bo: `Bo${o.bestOf}` },
        act: { kind: "scrim", id: o.id, date: o.date, mode: o.mode, bestOf: o.bestOf },
      });
      n++;
    }
    return n;
  }

  /** the 1v1s the user asked for in a message: his answer comes the next day */
  function syncChallenges(state, d) {
    const rv = service("rivals");
    if (!rv) return;
    // when rivals cannot say what is open, nothing is decided (else every 1v1 would read as declined)
    const open = safe("rivals open", () => rv.open() || [], null);
    if (!Array.isArray(open)) return;
    for (const [id, c] of Object.entries(d.chals)) {
      const now = open.find((x) => String(x.id) === id);
      if (now && now.status === "scheduled" && c.state === "sent") {
        c.state = "accepted";
        push(state, d, c.pid, { by: "them", key: "challenge:accepted", v: line(state, d, c.pid, "them", T.ANSWER.challenge.accepted, `chacc:${id}`), vars: { day: dayName(state, now.when) } });
      } else if (!now) {
        if (c.state === "sent") push(state, d, c.pid, { by: "them", key: "challenge:declined", v: line(state, d, c.pid, "them", T.ANSWER.challenge.declined, `chdec:${id}`) });
        delete d.chals[id];
      }
    }
  }

  /** the players of a list in the order they are asked to write: the same order for the same day and reason */
  const pickOrder = (state, list, key) => L.seededOrder(list, ctx.career.rand(`social:who:${key}:${state.currentDate}`));
  const chance = (state, key, p) => ctx.career.rand(`social:${key}:${state.currentDate}`)() < p;

  /** the day's messages (after the game's day: ranked and rivals have done theirs) */
  function daily(state) {
    if (!on(state)) return;
    const d = data(state);
    const u = userOf(state);
    if (!u) return;
    syncOffers(state, d);
    syncChallenges(state, d);
    if (d.day.date === state.currentDate) return;
    d.day = { date: state.currentDate, inbound: 0 };
    if (setting("dms") === false) {
      d.team = u.teamId;
      return;
    }
    const ppl = people(state, d).groups;
    const friends = ppl.friends.concat(ppl.party).filter((p) => !p.team && p.him >= 10);
    const pause = Number(setting("dmPause")) || L.LIMIT.pause;
    /**
     * He writes, if he may: not more than LIMIT.inbound messages a day from everyone, one a day from him, the
     * same kind from him again only after the pause (got: the welcome per team), and only a line this
     * conversation has not had for a long time (else he stays quiet).
     */
    const write = (p, kind, vars, got) => {
      if (!p || d.day.inbound >= L.LIMIT.inbound) return false;
      const th = threadOf(d, p.id);
      const as = got || kind;
      if (!L.mayWrite(th.got, as, state.currentDate, pause)) return false;
      const v = line(state, d, p.id, "them", T.WRITE[kind], `${kind}:${p.id}:${state.currentDate}`, false);
      if (v < 0) return false;
      d.day.inbound++;
      th.got[as] = state.currentDate;
      th.got.day = state.currentDate;
      const m = push(state, d, p.id, { by: "them", key: kind, v, vars: vars || {} });
      // the window shows a card ("Lesen" opens the conversation); ranked invites and scrims have ranked's own card
      safe("push dm", () => ctx.ui.push("dm", { pid: p.id, name: p.name, kind, text: msgText(m) }));
      return true;
    };
    // a new team: the new team-mates say welcome (the two with the most to say)
    if (d.team != null && u.teamId != null && u.teamId >= 0 && d.team !== u.teamId) {
      const t = teamOf(state, u.teamId);
      const mates = ppl.team.concat(ppl.friends, ppl.rivals, ppl.known).filter((p) => p.team).sort((a, b) => b.followers - a.followers).slice(0, 2);
      for (const p of mates) write(p, "welcome", { club: t ? t.name : "" }, `welcome:${u.teamId}`);
    }
    d.team = u.teamId;
    // yesterday's series of the user's team: a friend congratulates or comforts, a rival may rub it in
    const s = lastSeries(state, u.teamId, 1);
    // one message per event: the first player in the day's order who may write it does, nobody else
    const first = (list, key, kind, vars) => pickOrder(state, list, key).some((p) => write(p, kind, vars));
    if (s && !d.done[`res:${s.fixture.id}`]) {
      d.done[`res:${s.fixture.id}`] = state.currentDate;
      if (s.won && chance(state, "won", 0.6)) first(friends, "won", "won", { opp: s.opp });
      if (!s.won && chance(state, "lost", 0.4)) first(friends, "lost", "lost", { opp: s.opp });
      if (!s.won) {
        const rivals = ppl.rivals.filter((p) => p.him <= -20);
        const loud = rivals.filter((p) => ["cocky", "salty", "hype"].includes(L.personaOf(p.id)));
        if (rivals.length && chance(state, "jab", loud.length ? 0.5 : 0.2)) first(loud.length ? loud : rivals, "jab", "jab", {});
      }
    }
    // a match today: a team-mate gets the user ready
    const m = matchToday(state, u.teamId);
    if (m && !d.done[`md:${m.fixture.id}`]) {
      d.done[`md:${m.fixture.id}`] = state.currentDate;
      const mates = ppl.team.concat(ppl.friends, ppl.party).filter((p) => p.team && p.him >= 0);
      if (chance(state, "matchday", 0.35)) first(mates, "matchday", "matchday", { opp: m.opp });
    }
    // now and then a friend just says hello (nobody wrote with him for five days)
    const quiet = friends.filter((p) => !p.last || L.daysBetween(String(p.last).slice(0, 10), state.currentDate) >= 5);
    if (chance(state, "hello", 0.07)) first(quiet, "hello", "hello", {});
    // the done list stays short
    const keep = addDays(state.currentDate, -30);
    for (const [k, v] of Object.entries(d.done)) if (typeof v === "string" && v < keep) delete d.done[k];
  }

  ctx.events.on("ranked:game", () => safe("ranked messages", () => {
    const state = ctx.game.state();
    if (on(state)) syncOffers(state, data(state));
  }));
  ctx.events.on("game:day-advanced", ({ state }) => safe("day", () => daily(state)));
  ctx.events.on("game:career-loaded", ({ state }) =>
    safe("load", () => {
      if (!on(state)) return;
      const d = data(state);
      const u = userOf(state);
      if (d.team == null && u) d.team = u.teamId;
      syncOffers(state, d);
    })
  );

  // ------------------------------------------------------------------ open things (the invites tab)

  function openList(state) {
    const u = userOf(state);
    const rk = service("ranked");
    const rv = service("rivals");
    const out = service("clan-tag")?.offers(state) || [];
    if (rk) {
      for (const inv of safe("invites", () => rk.invites() || [], [])) {
        const p = playerOf(state, inv.pid);
        const t = p ? teamOf(state, p.teamId) : null;
        out.push({ kind: "party", pid: inv.pid, name: inv.name, org: t ? t.abbrev || t.name : null, mode: inv.mode, modeName: modeName(inv.mode), until: dayName(state, inv.until), again: inv.why === "again" });
      }
      const sc = safe("scrims", () => rk.scrims(), { offers: [], next: null }) || { offers: [] };
      for (const o of sc.offers || []) out.push({ kind: "scrim", id: o.id, pid: o.from, name: o.name, org: o.clubTag, club: o.club, mode: modeName(o.mode), bo: `Bo${o.bestOf}`, day: dayName(state, o.date) });
      if (sc.next) out.push({ kind: "scrimNext", id: sc.next.id, pid: sc.next.from, name: sc.next.name, org: sc.next.clubTag, club: sc.next.club, mode: modeName(sc.next.mode), bo: `Bo${sc.next.bestOf}`, day: dayName(state, sc.next.date), today: sc.next.today });
    }
    if (rv && u) {
      for (const c of safe("rivals open", () => rv.open() || [], [])) {
        const other = c.from === u.id ? c.to : c.from;
        const p = playerOf(state, other);
        const t = p ? teamOf(state, p.teamId) : null;
        const base = { id: c.id, pid: other, name: p ? p.name : "?", org: t ? t.abbrev || t.name : null, text: c.text || "", when: c.when ? dayName(state, c.when) : null };
        if (c.status === "pending" && c.to === u.id) out.push({ kind: "challenge", ...base });
        else if (c.status === "pending") out.push({ kind: "challengeSent", ...base });
        else if (c.status === "scheduled") out.push({ kind: "showmatch", ...base });
      }
    }
    return out;
  }

  // ------------------------------------------------------------------ the window

  const unreadOf = (d) => Object.values(d.threads).reduce((n, th) => n + (th.unread || 0), 0);
  /** answers waiting for the user: invites, scrim offers, challenges to him */
  const needsAnswer = (list) => list.filter((x) => x.kind === "clan" || x.kind === "party" || x.kind === "scrim" || x.kind === "challenge").length;

  ctx.ui.snapshot((state) => {
    if (!on(state)) return { on: false };
    const d = data(state);
    return safe(
      "snapshot",
      () => ({ on: true, unread: unreadOf(d), open: needsAnswer(openList(state)), dms: setting("dms") !== false }),
      { on: true, unread: unreadOf(d), open: 0 }
    );
  });

  const current = () => {
    const state = ctx.game.state();
    if (!on(state)) throw new Error("social:career");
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

  /** the lists of the panel: friends, conversations, open things */
  ctx.actions.register(
    "view",
    () => {
      const state = current();
      const d = data(state);
      const ppl = people(state, d);
      const threads = Object.entries(d.threads)
        .filter(([, th]) => th.m && th.m.length)
        .map(([id, th]) => {
          const p = playerOf(state, Number(id));
          const t = p ? teamOf(state, p.teamId) : null;
          return { pid: Number(id), name: p ? p.name : "?", org: t ? t.abbrev || t.name : null, unread: th.unread || 0, last: th.last, preview: previewOf(th.m[th.m.length - 1]), day: dayName(state, th.m[th.m.length - 1].date), open: th.m.some((m) => m.act && !m.act.state && actView(state, m.act) && actView(state, m.act).state === "open") };
        })
        .sort((a, b) => String(b.last || "").localeCompare(String(a.last || "")));
      return { ok: true, people: ppl.groups, count: ppl.count, threads, open: openList(state), today: state.currentDate };
    },
    READ
  );
  ctx.actions.register("thread", (q) => {
    const state = current();
    const d = data(state);
    const v = threadView(state, d, q && q.pid);
    return v ? { ok: true, ...v } : { ok: false, error: "player" };
  }, READ);
  ctx.actions.register("read", (q) => read(current(), q && q.pid));
  ctx.actions.register("readAll", (q) => saved(readAll(current(), (q && q.what) || "all")));
  ctx.actions.register("send", (q) => saved(send(current(), q)));
  ctx.actions.register("answer", (q) => saved(answer(current(), q)));

  // your own staff (plugin player-staff): their chat lives in the same Messages as everyone else's
  const staffSvc = () => (ctx.services.has("player-staff") ? ctx.services.get("player-staff") : null);
  /** the day labels the panel shows over messages ("heute", "Mo 23.02.") */
  const withDays = (state, c) => (c && c.ok && Array.isArray(c.messages) ? { ...c, messages: c.messages.map((m) => ({ ...m, day: dayName(state, m.date) })) } : c);
  ctx.actions.register("staffChat", (q) => {
    const svc = staffSvc();
    const state = current();
    return svc && typeof svc.chat === "function" ? withDays(state, svc.chat(q && q.role, state)) : { ok: false, error: "off" };
  }, READ);
  ctx.actions.register("staffRead", (q) => {
    const svc = staffSvc();
    return svc && typeof svc.read === "function" ? saved(svc.read(q && q.role, current())) : { ok: false };
  });
  ctx.actions.register("staffSay", (q) => {
    const svc = staffSvc();
    const state = current();
    if (!svc || typeof svc.say !== "function") return { ok: false, error: "off" };
    const r = saved(svc.say(q || {}, state));
    return r && r.ok ? { ...r, chat: withDays(state, r.chat) } : r;
  });

  // the game's own chats (coach, agent, creators' DMs) in the panel
  ctx.actions.register("gameChat", (q) => {
    const state = current();
    return gameChat(state, q && q.kind, q && q.id);
  }, READ);
  ctx.actions.register("gameRead", (q) => saved(gameRead(current(), q && q.kind, q && q.id)));
  ctx.actions.register("creatorSay", (q) => saved(creatorSay(current(), q)));

  ctx.log.info("Friends & messages ready");

  return { _internal: { gameChat, gameRead, creatorSay, knownIds, people, personOf, threadView, send, answer, daily, syncOffers, syncChallenges, openList, lastSeries, matchToday, data } };
};
