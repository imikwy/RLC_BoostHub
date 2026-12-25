"use strict";

/**
 * Road to Pro together (co-op): a friend of yours walks the road with you, as a real team mate.
 *
 *  - The friend is a player of this career (the coop plugin makes them, `rlcCoop` on the player) and stands in the
 *    stack like any mate: 2v2 cups for the two of you, a third for 3v3, 6Mans on the same side, a trial together and one
 *    contract each when a club wants you.
 *  - A person speaks for themselves: r.humans holds their names, and Discord.post() drops every line the scene would
 *    write in their name. Nobody poaches, tests or replaces them, and no day simulates games they did not play.
 *  - This hub's career is the one truth. The friend sees it through friendView() (coop/road.js) and answers with
 *    suggestions (asks), votes and chat; only the user's own click changes the career.
 *  - What the two did together is kept in r.duo: series, games, everybody's numbers, moments, the last recaps.
 *
 * The rules are pure (exported for the tests); makeDuo() wires them to the career and the co-op service.
 */

const Discord = require("./discord");
const World = require("./world");
const Career = require("./career");
const SixMans = require("./sixmans");

const RECAPS = 12;
const MOMENTS = 40;
const CHAT = 60;
const ASK_MS = 10 * 60 * 1000;
/** a series count or a run that is worth a moment */
const WINS = [10, 25, 50, 100, 250, 500];
const STREAKS = [3, 5, 10, 15, 25];

const low = (x) => String(x || "").toLowerCase();
const num = () => ({ games: 0, goals: 0, assists: 0, saves: 0, shots: 0, best: 0, cash: 0 });
const add = (to, line) => {
  to.games++;
  for (const k of ["goals", "assists", "saves", "shots"]) to[k] += Number(line?.[k]) || 0;
};

/** r.duo, whole whatever an older save has of it */
function ensure(r) {
  const d = (r.duo ||= {});
  d.people ||= {};
  d.me ||= num();
  for (const k of ["series", "wins", "losses", "streak", "top", "rw", "rl"]) d[k] = Number(d[k]) || 0;
  for (const k of ["moments", "recaps", "chat"]) if (!Array.isArray(d[k])) d[k] = [];
  d.votes ||= {};
  d.key ||= Math.random().toString(36).slice(2, 12); // which road this is, for the friend's hub
  return d;
}

/** a moment, once per id, the newest first */
function moment(r, id, kind, o = {}) {
  const d = ensure(r);
  if (d.moments.some((m) => m.id === id)) return null;
  const m = { id, kind, date: r.day, ...(o.n != null ? { n: o.n } : {}), ...(o.x ? { x: String(o.x) } : {}) };
  d.moments.unshift(m);
  d.moments.splice(MOMENTS);
  return m;
}

/** the games of a series as wins and losses of our side, from the game's own list; [] when it does not say */
function gamesOf(list, home = true) {
  return (list || [])
    .map((g) => {
      const h = Number(g?.homeGoals ?? g?.home), a = Number(g?.awayGoals ?? g?.away);
      return Number.isFinite(h) && Number.isFinite(a) && h !== a ? h > a === home : null;
    })
    .filter((x) => x != null);
}
/** the first two lost, the series won */
const reversed = (games, won) => Boolean(won && games.length >= 5 && !games[0] && !games[1]);

/**
 * A series the team played with the friend in it. x: { kind: "cup" | "six" | "trial", id, fixtureId, title, stage, opp,
 * org, won, score: [mine, theirs], games }. Returns the recap that was made.
 */
function series(r, pids, x) {
  const d = ensure(r);
  d.series++;
  d[x.won ? "wins" : "losses"]++;
  d.streak = x.won ? Math.max(1, d.streak + 1) : Math.min(-1, d.streak - 1);
  d.top = Math.max(d.top, d.streak);
  for (const pid of pids) {
    const p = d.people[pid];
    if (p) (p.series = (p.series || 0) + 1), (p.wins = (p.wins || 0) + Number(x.won));
  }
  const recap = { id: x.id, fixtureId: x.fixtureId ?? null, kind: x.kind, date: r.day, title: x.title || "", stage: x.stage || "", opp: x.opp || "", won: Boolean(x.won), score: x.score, live: false, lines: [], best: "", road: d.key, tier: x.tier || "", bestOf: x.bestOf || 0 };
  d.recaps.unshift(recap);
  d.recaps.splice(RECAPS);
  if (x.won) {
    moment(r, "win", "win", { x: x.opp });
    if (WINS.includes(d.wins)) moment(r, "wins:" + d.wins, "wins", { n: d.wins });
    if (STREAKS.includes(d.streak) && d.streak === d.top) moment(r, "streak:" + d.streak, "streak", { n: d.streak });
    if (reversed(x.games || [], true)) moment(r, "reverse:" + x.id, "reverse", { x: x.opp });
    if (x.org) moment(r, "org", "org", { x: x.opp });
  }
  return recap;
}

/** a cup the team finished: what it became goes onto its last recap, everybody's share onto their account */
function cupOver(r, x, pids = []) {
  const d = ensure(r);
  if (x.money > 0) {
    d.me.cash = (d.me.cash || 0) + Math.round(x.money);
    for (const pid of pids) if (d.people[pid]) (d.people[pid].stats ||= num()).cash = (d.people[pid].stats.cash || 0) + Math.round(x.money);
  }
  const recap = d.recaps.find((y) => y.kind === "cup" && String(y.id).startsWith(x.id + "/"));
  if (recap) Object.assign(recap, { champion: Boolean(x.champion), place: x.place || null, deep: Boolean(x.deep), money: Math.round(x.money || 0) });
  if (x.champion) moment(r, "cup:" + x.id, "cup", { x: x.title });
  if (x.money > 0) moment(r, "money", "money", { n: Math.round(x.money) });
}

/**
 * One game played together in Rocket League: everybody's line onto the totals. d.tally: { [ev.key]: { name: line } }
 * keeps the series' sum in the save, also over a series that is cut off and gone on with later (a new fixture); when the series is over it becomes the recap's lines, and the better of the people gets the
 * point in their own little duel. Returns the recap of a finished series, else null.
 */
function game(r, ev) {
  const d = ensure(r), id = "s:" + (ev.key ?? ev.fixtureId);
  const tally = (d.tally ||= {}), sum = (tally[id] ||= {});
  for (const k of Object.keys(tally).slice(0, -4)) delete tally[k];
  for (const l of ev.lines || []) {
    if (l.me) add(d.me, l);
    else if (l.pid != null && d.people[l.pid]) add((d.people[l.pid].stats ||= num()), l);
    const key = `${l.team}:${l.name}`;
    const row = sum[key] || { name: l.name, team: l.team, me: Boolean(l.me), pid: l.pid ?? null, human: Boolean(l.me || l.pid != null), goals: 0, assists: 0, saves: 0, shots: 0, score: 0 };
    for (const k of ["goals", "assists", "saves", "shots", "score"]) row[k] += Number(l[k]) || 0;
    sum[key] = row;
  }
  if (!ev.over) return null;
  delete tally[id];
  const recap = d.recaps.find((x) => x.fixtureId === ev.fixtureId);
  if (!recap) return null;
  recap.live = true;
  recap.lines = Object.values(sum).sort((a, b) => a.team - b.team || b.score - a.score);
  const people = recap.lines.filter((x) => x.human && x.team === 0);
  const top = people.length > 1 && people[0].score > people[1].score ? people[0] : null;
  recap.best = top ? top.name : "";
  if (top?.me) d.me.best++;
  else if (top && d.people[top.pid]) (d.people[top.pid].stats ||= num()).best++;
  return recap;
}

function makeDuo({ ctx, log, safe, dataOf, cardOf, faTeam, userOf, setUp, ranked }) {
  const svc = () => {
    const s = ctx.services.has("coop") ? safe("coop", () => ctx.services.get("coop"), null) : null;
    return s && typeof s.roadTell === "function" ? s : null;
  };
  /** the friends' players of this career */
  const people = (state) => (state?.players || []).filter((p) => p && p.rlcCoop && !p.retired);
  const isHuman = (state, name) => people(state).some((p) => low(p.name) === low(name));
  /** the friends who are in the team now: of the stack, or of the club after a contract */
  const mates = (state, r) => people(state).filter((p) => p.teamId === state.userTeamId && (r.club || placed(state, r, p)));
  /** does this very player hold a place in the stack? (somebody else of the same name is not them) */
  const placed = (state, r, p) => r.stack.includes(p.name) && Career.findPlayer(state, r, p.name)?.id === p.id;
  const live = (pid) => safe("friend", () => svc()?.friendOfPlayer(pid), null) || null;
  /** the friend can play now: online and in the career party (Rocket League opens at the start) */
  const here = (pid) => {
    const f = live(pid);
    return Boolean(f?.online && f.inParty);
  };
  const push = (name, body) => safe("push", () => ctx.ui.push(name, body || {}));

  // ---- into the team

  /** may the roster change now? Not in the middle of a cup */
  const locked = (r) => Object.values(r.entries || {}).some((en) => en.resume || en.fixtureId != null || en.rounds?.length);

  /** a friend onto the free agent's side: off every club's lists, without a contract */
  function detach(state, p) {
    for (const club of state.teams)
      if (club.id !== state.userTeamId && !club.national && !club.duelSide && club.playerIds?.includes(p.id)) {
        club.playerIds = club.playerIds.filter((x) => x !== p.id);
        if (Array.isArray(club.lineup)) club.lineup = club.lineup.filter((x) => x !== p.id);
      }
    p.teamId = state.userTeamId;
    p.contractSeasons = 9;
    p.wage = 0;
  }
  const levelOf = (r) => ({ 1: Math.round(r.mmr1 || 1150), 2: Math.round(r.mmr2 || r.mmr || 1450), 3: Math.round(r.mmr3 || r.mmr || 1450) });
  /** two friends start on the same level: whoever joins has the ratings the user has now */
  function level(state, r, p) {
    const mmr = levelOf(r), x = r.duo.people[p.id], sig = Object.values(mmr).join();
    if (x.level === sig) return;
    x.level = sig;
    safe("same level", () => ranked()?.levelFriend?.(state, p.id, mmr));
    const now = { mmr1: mmr[1], mmr2: mmr[2], mmr3: mmr[3], peakMmr: Math.max(mmr[2], mmr[3]) };
    if (r.mateStats?.[p.name]) Object.assign(r.mateStats[p.name], now);
    const c = r.contacts.find((y) => y.playerId === p.id);
    if (c) Object.assign(c, now, { mmr: mmr[2] });
    p.roadRated = false; // the rating follows (main.js syncStackToFaTeam)
  }

  function join(state, r, p) {
    // a bot of the same name in the team (a friend paired anew: their old player stayed as one) makes room for them
    const twin = r.stack.find((n) => low(n) === low(p.name));
    if (r.club || low(p.name) === low(r.name) || (!twin && r.stack.length >= 2)) return false;
    const old = twin ? Career.findPlayer(state, r, twin) : null;
    if (old && (old.id === p.id || old.rlcCoop)) return false;
    const d = ensure(r);
    if (old) {
      if (!d.people[p.id] && d.people[old.id]) d.people[p.id] = d.people[old.id];
      delete d.people[old.id];
      old.teamId = -1;
    }
    if (twin) r.stack = r.stack.filter((n) => n !== twin);
    const known = d.people[p.id];
    r.friends = [...new Set([...(r.friends || []), p.name])];
    const meta = ((r.friendMeta ||= {})[p.name] ||= { since: r.day, chem: 70, talks: 0 });
    meta.removed = false;
    if (!known) {
      const mmr = levelOf(r);
      r.contacts = r.contacts.filter((c) => low(c.name) !== low(p.name));
      r.contacts.push({ id: "p:" + p.id, playerId: p.id, name: p.name, mmr: mmr[2], mmr1: mmr[1], mmr2: mmr[2], mmr3: mmr[3], peakMmr: mmr[2], type: "loyal", pro: false });
      (r.mateStats ||= {})[p.name] = { mmr1: mmr[1], mmr2: mmr[2], mmr3: mmr[3], peakMmr: mmr[2], sixRank: r.six?.rank || null, form: 0, trend: "steady", commitment: "locked", sessions: [] };
      d.people[p.id] = { name: p.name, since: r.day, series: 0, wins: 0, stats: num() };
      level(state, r, p);
      if (r.six) (r.six.ranks ||= {})["p:" + p.id] = r.six.rank;
    }
    let contact = r.contacts.find((c) => c.name === p.name);
    if (!contact) r.contacts.push((contact = { id: "p:" + p.id, name: p.name, mmr: r.mmr2 || r.mmr, type: "loyal", pro: false }));
    contact.playerId = p.id;
    r.chem = r.stack.length ? Math.round(((r.chem ?? 50) + 70) / 2) : Math.max(r.chem ?? 50, 65);
    r.stack.push(p.name);
    if (!r.cup2v2Partner && !Object.values(r.entries || {}).some((en) => en.event?.mode === 2)) r.cup2v2Partner = p.name;
    if (!r.teamName) {
      r.teamName = World.jokeTeamName(`${r.since}:${r.name}`);
      r.crest = World.makeCrest(r.teamName);
    }
    detach(state, p);
    Discord.post(r, "group:stack", `${p.name} joined the team chat.`, "System", { system: true });
    moment(r, "start:" + p.id, "start", { x: p.name });
    if (r.life) r.life.version++;
    log.info(`road to pro together: ${p.name} is in the team`);
    return true;
  }

  /**
   * Keeps the road true to who is in the career: the people's names, and a friend who has a player on the free agent's
   * side without a place gets one while there is room. True when the team changed.
   */
  function sync(state, r) {
    if (!r) return false;
    const list = people(state);
    r.humans = list.map((p) => p.name).filter((n) => low(n) !== low(r.name)); // never the user's own name
    if (!list.length) return false;
    const d = ensure(r);
    // until somebody has played, the friend starts where the user starts, also when that is chosen later (Ranked's start)
    if (!d.series && !d.rw && !d.rl && !r.rankedGamesPlayed) for (const p of list) if (d.people[p.id] && placed(state, r, p)) level(state, r, p);
    const fa = faTeam(state);
    if (!fa || r.club || locked(r)) return false;
    let changed = false;
    for (const p of list) if ((p.teamId === fa.id || p.teamId === -1) && !placed(state, r, p) && !d.people[p.id]?.out && join(state, r, p)) changed = true;
    if (changed) setUp(state, r);
    return changed;
  }

  /** the user brings a friend in, for one of the others when the team is full */
  function bring(state, r, pid, out) {
    const p = people(state).find((x) => x.id === Number(pid));
    const fa = faTeam(state);
    if (!p || !fa || r.club) return { ok: false, why: "invalid" };
    if (locked(r)) return { ok: false, why: "locked", message: "Finish the current cup before changing the roster." };
    if (placed(state, r, p)) return { ok: true };
    if (low(p.name) === low(r.name)) return { ok: false, why: "name", message: "Your friend needs another name than yours." };
    if (r.stack.length >= 2 && !r.stack.some((n) => low(n) === low(p.name))) {
      const old = r.stack.find((n) => n === out && !isHuman(state, n));
      if (!old) return { ok: false, why: "full", message: "Your 3-man stack is already full." };
      r.stack = r.stack.filter((n) => n !== old);
      if (r.cup2v2Partner === old) r.cup2v2Partner = null;
    }
    delete ensure(r).people[p.id]?.out;
    if (!join(state, r, p)) return { ok: false, why: "invalid" };
    setUp(state, r);
    // what the team is entered in gets the new line-up; a cup it cannot play any more is given back
    for (const [id, en] of Object.entries(r.entries || {})) {
      if (en.event.mode < 2) continue;
      const roster = Career.lineup(state, r, en.event);
      if (!roster) {
        delete r.entries[id];
        continue;
      }
      en.roster = roster;
      const mine = en.draw?.teams?.find((x) => x.key === "user");
      if (mine) mine.core = roster.map((x) => x.id);
    }
    return { ok: true };
  }

  /** the user takes a friend out of the team: they stay a friend, and do not come back by themselves */
  const takenOut = (state, r, name) => {
    const p = people(state).find((x) => low(x.name) === low(name));
    if (p) (ensure(r).people[p.id] ||= { name: p.name, since: r.day, series: 0, wins: 0, stats: num() }).out = true;
  };

  // ---- what the two did

  /** the players of a roster ([{ id }] or [{ playerId }]) who are friends of the user */
  const among = (state, roster) => {
    const ids = new Set(people(state).map((p) => p.id));
    return (roster || []).map((x) => Number(x?.playerId ?? x?.id)).filter((id) => ids.has(id));
  };
  function onSeries(state, r, roster, x) {
    const pids = among(state, roster);
    if (!pids.length) return null;
    return series(r, pids, x);
  }
  function onCup(state, r, roster, x) {
    const pids = among(state, roster);
    if (pids.length) cupOver(r, x, pids);
  }
  function onRanked(state, r, mates, won) {
    if (!among(state, mates).length) return;
    const d = ensure(r);
    d[won ? "rw" : "rl"]++;
    changed();
  }
  ctx.events.on("coop:road-game", (ev) =>
    safe("road game together", () => {
      const state = ctx.game.state(), r = dataOf(state)?.scene;
      if (!r || !ev) return;
      const recap = game(r, ev);
      if (recap) {
        for (const p of mates(state, r)) if (recap.lines.some((l) => l.pid === p.id)) safe("recap", () => svc()?.roadTell(p.id, "road:recap", recapFor(state, recap, p.id)));
        push("duoRecap", { id: recap.id });
        safe("save", () => ctx.game.matchRunning() || ctx.game.save());
      }
      changed();
    })
  );

  const lineFor = (l, pid) => ({ name: l.name, team: l.team, you: l.pid === pid, host: Boolean(l.me), human: Boolean(l.human), goals: l.goals, assists: l.assists, saves: l.saves, shots: l.shots, score: l.score });
  const recapFor = (state, x, pid) => ({ ...x, lines: (x.lines || []).slice(0, 6).map((l) => lineFor(l, pid)) });

  // ---- the friend asks, votes and writes; the user answers

  const asks = new Map();
  const sent = new Map(); // pid -> the view as last sent
  const askKey = (pid, b) => [pid, b.what, b.id || "", b.mode || ""].join("|");
  const prune = () => {
    for (const [k, x] of asks) if (Date.now() - x.at > ASK_MS) asks.delete(k);
  };
  /** does what was asked still make sense? */
  function stands(state, r, x) {
    const en = Object.hasOwn(r.entries || {}, x.id) ? r.entries[x.id] : null;
    if (x.what === "cup") return Boolean(en && en.fixtureId == null);
    if (x.what === "enter") return !en && World.generateCalendar(r, state.currentDate).some((e) => e.id === x.id && World.entryState(r, e).code === "open");
    return true;
  }
  function takeAsk(id) {
    prune();
    const x = asks.get(id);
    if (x) asks.delete(id);
    return x || null;
  }
  function answer(x, yes) {
    if (x) safe("answer", () => svc()?.roadTell(x.pid, "road:answer", { what: x.what, id: x.id, mode: x.mode, yes: Boolean(yes) }));
    changed();
  }

  function keep(r, line) {
    const d = ensure(r);
    if (d.chat.some((x) => x.id === line.id)) return false;
    d.chat.push(line);
    d.chat.splice(0, Math.max(0, d.chat.length - CHAT));
    return true;
  }
  /** the user writes to the friends of the team: their hubs, the page and (feed) the team chat on Discord */
  function say(state, r, text, feed = true) {
    const clean = String(text || "").replace(/\s+/g, " ").trim().slice(0, 240);
    if (!clean) return { ok: false, why: "empty" };
    const line = { id: `h${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`, text: clean, from: r.name, at: Date.now(), date: r.day, pid: null };
    keep(r, line);
    if (feed && !r.club && r.stack.length) Discord.post(r, "group:stack", clean, r.name);
    let sent = 0;
    for (const p of mates(state, r)) if (safe("chat", () => svc()?.roadTell(p.id, "road:chat", { id: line.id, text: clean, from: r.name, at: line.at, host: true }), false)) sent++;
    return { ok: true, sent };
  }
  /** a line of the team chat on Discord (its own post is made there): the friends read it too */
  const tellChat = (state, r, text) => say(state, r, text, false);

  ctx.events.on("coop:road", (m) =>
    safe("road message", () => {
      const state = ctx.game.state(), r = dataOf(state)?.scene;
      const p = people(state).find((x) => x.id === Number(m?.playerId));
      if (!r || !p) return;
      const b = m.body || {};
      if (m.type === "road:hello") return sendView(state, r, p.id, true);
      if (m.type === "road:chat") {
        if (!keep(r, { id: b.id, text: b.text, from: p.name, at: Date.now(), date: r.day, pid: p.id })) return;
        ensure(r).unread = (r.duo.unread || 0) + 1;
        if (!r.club && r.stack.includes(p.name)) Discord.post(r, "group:stack", b.text, p.name, { real: true, pingUser: true });
        // the other friends of the team read it too
        for (const o of mates(state, r)) if (o.id !== p.id) svc()?.roadTell(o.id, "road:chat", { id: b.id, text: b.text, from: p.name, at: Date.now(), host: true });
        safe("toast", () => svc()?.toast?.(p.name, b.text));
        push("duoChat", { name: p.name, text: b.text });
      } else if (m.type === "road:vote") {
        const d = ensure(r);
        (d.votes[b.key] ||= {})[p.id] = b.yes ? 1 : -1;
        const keys = Object.keys(d.votes);
        for (const k of keys.slice(0, Math.max(0, keys.length - 30))) delete d.votes[k];
        push("duoVote", { name: p.name, key: b.key, yes: b.yes });
      } else if (m.type === "road:ask") {
        prune();
        const x = { ...b, pid: p.id, name: p.name, at: Date.now() };
        if (!stands(state, r, x)) return answer(x, false);
        const id = askKey(p.id, b), again = asks.has(id);
        asks.set(id, { ...x, key: id });
        while (asks.size > 6) asks.delete(asks.keys().next().value);
        if (!again) {
          push("duoAsk", { ...describe(state, r, asks.get(id)) });
          // in Rocket League too, while the user is in its menu or in free play
          const said = { cup: { de: "Lass uns spielen", en: "Let's play our match" }, enter: { de: "Melden wir uns an?", en: "Shall we enter a cup?" }, six: { de: "6Mans?", en: "6Mans?" }, ranked: { de: "Ranked?", en: "Ranked?" }, day: { de: "Fertig für heute", en: "Done for today" } }[b.what];
          safe("toast", () => svc()?.toast?.(p.name, typeof ctx.t === "function" ? ctx.t(said) : said.en));
        }
      }
      changed();
    })
  );
  const describe = (state, r, x) => {
    const e = x.id ? r.entries?.[x.id]?.event || World.generateCalendar(r, state.currentDate).find((y) => y.id === x.id) : null;
    return { key: x.key, what: x.what, id: x.id || null, mode: x.mode || null, name: x.name, title: e?.title || null };
  };

  // another career: nothing of the last one hangs over
  ctx.events.on("game:career-loaded", () => {
    asks.clear();
    sent.clear();
    changed(true);
  });
  for (const ev of ["coop:party", "coop:friend-online"]) ctx.events.on(ev, (m) => safe("friend's state", () => (push("duo", {}), m?.online === true || m?.kind === "join" ? changed(true) : null)));
  ctx.events.on("coop:friend-player", () => safe("friend's player", () => {
    const state = ctx.game.state(), r = dataOf(state)?.scene;
    if (r && sync(state, r)) (push("duo", {}), changed(true));
  }));

  // ---- the road as the friend sees it

  const mmrOf = (r, p) => {
    const st = r.mateStats?.[p.name] || {};
    const flat = 1100 + Math.max(0, (Number(p.rating) || 60) - 45) * 32;
    return [st.mmr1 || flat * 0.68, st.mmr2 || flat, st.mmr3 || flat].map((x) => Math.round(x));
  };
  const vote = (r, key, pid) => ensure(r).votes[key]?.[pid] || 0;
  function friendView(state, r, pid) {
    const d = ensure(r), me = d.people[pid] || { stats: num() }, data = dataOf(state);
    const p = people(state).find((x) => x.id === pid);
    const inTeam = mates(state, r).some((x) => x.id === pid);
    const club = r.club ? state.teams.find((t) => t.id === state.userTeamId) : null;
    const others = club
      ? [...new Set([...(club.lineup || []), ...club.playerIds])].map((id) => state.players.find((x) => x.id === id)).filter((x) => x && x.id !== state.userPlayerId)
      : r.stack.map((n) => Career.findPlayer(state, r, n) || { name: n });
    const row = (x) => ({ name: x.name, mmr: mmrOf(r, x), human: Boolean(x.rlcCoop), you: x.id === pid });
    const list = [{ name: r.name, mmr: [r.mmr1, r.mmr2 || r.mmr, r.mmr3 || r.mmr].map((x) => Math.round(x || 0)), human: true, host: true }, ...others.map(row)];
    if (p && !inTeam) list.push(row(p));
    const entries = Object.values(r.entries || {}).filter((en) => en.event).sort((a, b) => (a.event.start < b.event.start ? -1 : 1));
    // what is due today, a cup with the friend in it before one the user plays alone
    const now = entries.filter((en) => en.event.start <= state.currentDate);
    const en = now.find((x) => among(state, x.roster).includes(pid)) || now[0] || entries.find((x) => x.event.mode > 1) || entries[0] || null;
    const card = en ? cardOf(state, r, en) : null;
    const open = World.generateCalendar(r, state.currentDate)
      .filter((e) => e.mode > 1 && e.start > state.currentDate && !r.entries[e.id] && World.entryState(r, e).code === "open" && !World.autoEvent(r, e) && Career.lineup(state, r, e))
      .slice(0, 5);
    const six = r.six || {};
    const lim = SixMans.dailyLimit(six, state.currentDate, r.pacing?.mode === "fast");
    const deal = data.offer ? { ...data.offer, kind: "offer" } : data.trial ? { ...data.trial, kind: "trial" } : data.invite ? { ...data.invite, kind: "invite" } : null;
    return {
      at: Date.now(),
      key: d.key,
      date: state.currentDate,
      season: Number(state.season) || 1,
      host: r.name,
      level: r.standing?.level || 1,
      team: { name: r.club || r.teamName || "", tag: club?.abbrev || r.crest?.tag || "", club: Boolean(r.club), official: Boolean(r.officialTeam), inTeam, chem: Math.round(r.chem ?? 50), people: list.slice(0, 7) },
      next: card ? { id: card.eventId, title: card.title, tier: card.tier, mode: card.mode, stage: card.stage, opp: card.oppName === "TBD" ? "" : card.oppName, oppMmr: Math.round(en.opponent?.mmr || 0), bestOf: card.bestOf, score: [en.resume?.homeWins || 0, en.resume?.awayWins || 0], start: card.start, due: card.today, last: en.event.end === state.currentDate, live: en.fixtureId != null, with: among(state, en.roster).includes(pid) } : null,
      cups: [
        ...entries.filter((x) => x !== en).slice(0, 3).map((x) => ({ id: x.event.id, title: x.event.title, tier: x.event.tier, mode: x.event.mode, start: x.event.start, prize: x.event.prize, entered: true })),
        ...open.map((e) => ({ id: e.id, title: e.title, tier: e.tier, mode: e.mode, start: e.start, prize: e.prize, vote: vote(r, "cup:" + e.id, pid) })),
      ],
      six: { rank: six.rank, points: Math.round(six.points || 1000), w: six.wins || 0, l: six.losses || 0, left: lim.remaining, lobby: Boolean(six.lobby) },
      deal: deal ? { kind: deal.kind, id: String(deal.id), club: deal.club, until: deal.expires, wins: deal.wins || 0, step: deal.step || 0, role: deal.role || "squad", both: inTeam, vote: vote(r, `deal:${deal.kind}:${deal.id}`, pid) } : null,
      duo: { since: me.since || null, series: d.series, wins: d.wins, losses: d.losses, streak: d.streak, top: d.top, rw: d.rw, rl: d.rl, you: me.stats || num(), host: d.me },
      moments: d.moments.slice(0, 10),
      recaps: d.recaps.slice(0, 3).map((x) => recapFor(state, x, pid)),
      chat: d.chat.slice(-12).map((x) => ({ id: x.id, text: x.text, from: x.from, at: x.at, me: x.pid === pid })),
    };
  }

  function sendView(state, r, pid, force) {
    const s = svc();
    if (!s || !live(pid)?.online) return false;
    const v = safe("friend's view", () => friendView(state, r, pid), null);
    if (!v) return false;
    const sig = JSON.stringify({ ...v, at: 0 });
    if (!force && sent.get(pid) === sig) return false;
    if (!s.roadTell(pid, "road:view", v)) return false;
    sent.set(pid, sig);
    return true;
  }
  let timer = null, forced = false;
  /** something on the road changed: the friends see it in a moment (many changes at once go as one) */
  function changed(force = false) {
    forced ||= force;
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const f = forced;
      forced = false;
      safe("friends' views", () => {
        const state = ctx.game.state(), r = dataOf(state)?.scene;
        if (r) for (const p of people(state)) sendView(state, r, p.id, f);
      });
    }, 700);
    timer.unref?.();
  }

  // ---- the road as the user's own pages see it

  function view(state, r) {
    const list = people(state);
    const d = r.duo;
    if (!list.length && !d?.series) return svc() ? { on: false, coop: true } : null;
    ensure(r);
    prune();
    const team = new Set(mates(state, r).map((p) => p.id));
    for (const [k, x] of asks) if (!stands(state, r, x)) asks.delete(k);
    return {
      on: true,
      coop: Boolean(svc()),
      mates: list.map((p) => {
        const f = live(p.id), x = d?.people?.[p.id] || r.duo.people[p.id] || {};
        return {
          pid: p.id, name: p.name, inTeam: team.has(p.id), online: Boolean(f?.online), inParty: Boolean(f?.inParty), invited: Boolean(f?.invited), linked: Boolean(f), game: f?.game || "off", ready: f?.ready || "ready", face: f?.face || null,
          mmr: mmrOf(r, p), rating: Math.round(Number(p.rating) || 0), since: x.since || null, series: x.series || 0, wins: x.wins || 0, stats: { ...num(), ...(x.stats || {}) },
        };
      }),
      me: r.duo.me, series: r.duo.series, wins: r.duo.wins, losses: r.duo.losses, streak: r.duo.streak, top: r.duo.top, ranked: [r.duo.rw, r.duo.rl],
      moments: r.duo.moments, recaps: r.duo.recaps, chat: r.duo.chat, unread: r.duo.unread || 0, votes: r.duo.votes,
      asks: [...asks.values()].map((x) => describe(state, r, x)),
      locked: locked(r),
      names: r.stack.filter((n) => !isHuman(state, n)),
    };
  }

  return { people, isHuman, mates, live, here, detach, sync, bring, takenOut, locked, among, onSeries, onCup, onRanked, say, tellChat, takeAsk, answer, view, friendView, changed, svc };
}

module.exports = { makeDuo, ensure, moment, gamesOf, reversed, series, cupOver, game, WINS, STREAKS };
