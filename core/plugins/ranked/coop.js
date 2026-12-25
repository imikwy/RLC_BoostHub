"use strict";

/**
 * Ranked together with a real friend (the coop plugin's friends, each a player of this career on the user's team).
 *
 * The friend is a mate of ranked's own party, like a pro who said yes, with these differences:
 *  - no dice: an invite goes to the friend's hub and they answer themselves ("party:answer"); no daily invite count
 *  - no AI life in ranked: the world never plays their games by itself, the AI never puts them in a match (as a
 *    random mate, an opponent, a known group), never asks the user to play, never lets them leave after a game
 *  - the match is played in Rocket League together: the host's game is the LAN server, the friend joins through the
 *    hub's tunnel, the host's PC runs the bots (coop plugin); no quick sim (the friend plays it)
 *  - the result comes from our BakkesMod plugin's scoreboard and counts for both (MMR kept by the host), and the
 *    friend's hub gets their part of it (their MMR before and after, the score, the lines)
 *
 * api: what ranked's main.js lends (see makeCoop's use there).
 */
module.exports = function makeCoop(api) {
  const { ctx, R, W, X, safe, playerOf, userOf, data, world, partyIds, mateOf, startParty, dropMate, isPro } = api;

  const svc = () => (ctx.services.has("coop") ? safe("coop service", () => ctx.services.get("coop"), null) : null);
  const v2 = () => {
    const s = svc();
    return s && Number(s.version) >= 2 ? s : null;
  };
  /** a co-op friend's player (made by the coop plugin) */
  const isCoop = (p) => !!(p && p.rlcCoop);
  const isCoopId = (state, pid) => isCoop(playerOf(state, pid));
  /** the co-op mates of today's party */
  const coopMates = (state, d) => partyIds(d).filter((pid) => isCoopId(state, pid));
  /** the real people of a match (co-op friends): its mates and its opponents who are co-op players; team 0 / 1 */
  const humansOf = (state, p) => {
    const out = new Map();
    for (const e of (p && p.mates) || []) if (e && e.kind === "p" && isCoopId(state, e.id)) out.set(e.id, 0);
    for (const e of (p && p.opps) || []) if (e && e.kind === "p" && isCoopId(state, e.id)) out.set(e.id, 1);
    return out;
  };
  /** world keys of the co-op players who are not in the party (never drawn by the AI into a match) */
  const skipKeys = (state, d) => {
    const inParty = new Set(partyIds(d));
    return state.players.filter((p) => isCoop(p) && !inParty.has(p.id)).map((p) => "p" + p.id);
  };

  /** the friends for the invite list: { id (pid), name, mmr, tier, div, online, game, inParty, invited, status } */
  function candidates(state, d, mode) {
    const s = v2();
    if (!s) return [];
    const w = world(state, d);
    const out = [];
    for (const f of safe("coop friends", () => s.friends({ make: true }), []) || []) {
      const p = playerOf(state, f.playerId);
      if (!p || !isCoop(p)) continue;
      const st = W.statsOf(w, "p" + p.id, mode);
      const r = st ? R.rankOf(st.mmr, mode) : null;
      let status = "ok";
      if (partyIds(d).includes(p.id)) status = "inParty";
      else if (!f.online) status = "offline";
      else if (f.invited) status = "invited";
      out.push({ id: p.id, name: f.name || p.name, mmr: st ? st.mmr : null, tier: r ? r.i : -1, div: r ? r.div : 0, online: !!f.online, game: f.game, status, coop: true });
    }
    return out;
  }

  /** the paired friends who are not in this career, with the ranks of their own one (coop's friendRanks) */
  function linked() {
    const s = v2();
    const list = s && typeof s.friendRanks === "function" ? safe("coop friend ranks", () => s.friendRanks(), []) : [];
    return (list || []).filter((f) => f && f.name && f.modes);
  }

  /** the user invites a friend: it goes to their hub; the answer comes later (event coop:party) */
  function invite(state, d, pid, mode) {
    const s = v2();
    if (!s) return X.ERR("coopOff");
    if (d.pending) return X.ERR("queued");
    if (partyIds(d).length >= W.PARTY.maxMates) return X.ERR("partyFull");
    const want = partyIds(d).length ? 3 : Number(mode) === 3 ? 3 : 2;
    const r = safe("coop invite", () => s.invite(pid, want), null);
    if (!r || !r.ok) return X.ERR((r && r.error) === "offline" ? "coopOffline" : "coopAway");
    return { ok: true, yes: false, pending: true, coop: true, name: r.name || (playerOf(state, pid) || {}).name || "" };
  }

  /** the friend said yes, left, or their game changed (coop plugin's event) */
  function onParty(state, d, ev) {
    const pid = Number(ev && ev.playerId);
    const p = playerOf(state, pid);
    if (!p || !isCoop(p)) return false;
    if (ev.kind === "join") {
      if (mateOf(d, pid)) return true;
      if (partyIds(d).length >= W.PARTY.maxMates) {
        safe("coop full", () => v2() && v2().remove(pid, "closed"));
        return false;
      }
      // they are in the ranked world (a new player since the last sync)
      const w = world(state, d);
      if (!w.pros[pid] && isPro(state, p)) W.syncPros(w, state.players.filter((x) => isPro(state, x)).map((x) => ({ id: x.id, rating: Number(x.rating) || 60, name: x.name })));
      startParty(state, d, pid, "coop");
      const x = mateOf(d, pid);
      if (x) x.coop = true;
      return true;
    }
    if (ev.kind === "leave") {
      if (!mateOf(d, pid)) return false;
      dropMate(state, d, pid, "coop");
      return true;
    }
    return ev.kind === "game";
  }

  /** the party ended or a mate went (day over, the user left): the friend's hub hears it */
  function closed(state, pids, why) {
    const s = v2();
    if (!s) return;
    for (const pid of pids) if (isCoopId(state, pid)) safe("coop remove", () => s.remove(pid, why));
  }

  /** may this party queue now? null or an error code */
  function queueCheck(state, d, how) {
    const mates = coopMates(state, d);
    if (!mates.length) return null;
    if (how === "sim") return "coopSim";
    const s = v2();
    if (!s) return "coopOff";
    for (const pid of mates) {
      const f = safe("coop friend", () => s.friendOfPlayer(pid), null);
      if (!f || !f.online || !f.inParty) return "coopAway";
      if (f.game !== "ready") return "coopGame";
    }
    return null;
  }

  /** the party mates' live state for the window: { [pid]: { online, game, why } } */
  function mateStates(state, d) {
    const s = v2();
    const out = {};
    for (const pid of coopMates(state, d)) {
      const f = s ? safe("coop friend", () => s.friendOfPlayer(pid), null) : null;
      out[pid] = { online: !!(f && f.online), inParty: !!(f && f.inParty), game: (f && f.game) || "off", why: (f && f.why) || "" };
    }
    return out;
  }

  /** the party's phase for the friends; view: the match as their guest screens show it (search, found) */
  const phase = (ph, mode, view) => {
    const s = v2();
    if (s) safe("coop phase", () => s.phase(ph, mode, view || null));
  };

  /**
   * Play the found match together: the bots' cars as the game builds them (botCarFor: each player's bot at its
   * strength, in its car), then the coop plugin runs the start. Returns ranked's answer at once; the start goes on.
   */
  function play(state, d, deps) {
    const p = d.pending;
    const s = v2();
    if (!s) return X.ERR("coopOff");
    const why = queueCheck(state, d, "rl");
    if (why) return X.ERR(why);
    // the friends of the shared queue: online, in the career party, their game ready
    for (const pid of p.pool || []) {
      const f = safe("coop friend", () => s.friendOfPlayer(pid), null);
      if (!f || !f.online || !f.inParty) return X.ERR("coopAway");
      if (f.game !== "ready") return X.ERR("coopGame");
    }
    const carFor = deps.mainFn("botCarFor");
    if (!carFor) return X.ERR("game");
    const engine = safe("engine", () => ctx.game.get("main", "engine"), null);
    const diff = engine ? safe("difficulty", () => Object.assign({}, engine.difficultyOf(state), { botSystem: engine.botSystemOf(state).id }), {}) : {};
    // for the bots plugin: a ranked match (no fixture of the career says so), so its strength settings stay out
    diff.rlcRanked = true;
    const w = world(state, d);
    const top = deps.topAnchor(state, w, p.mode);
    const u = userOf(state);
    const home = deps.teamOf(state, state.userTeamId);
    const away = deps.awayClub(state, p);
    // the real people in it (a party mate, or a friend the shared queue put in as a mate or an opponent)
    const humans = humansOf(state, p);
    const friends = new Set(humans.keys());
    const vs = new Set([...humans].filter(([, team]) => team === 1).map(([pid]) => pid));
    const cars = [];
    const bots = []; // in the order of the cars: { key, id, name (as RLBot names it), team }
    const ratings = [];
    const clans = ctx.services.has("clan-tag") ? ctx.services.get("clan-tag").match(state,p) : null;
    const carOf = (e, team, seat, club) => {
      const want = R.botRatingFor(e.mmr, p.mode, top, w.top) + (Number(e.form) || 0);
      let player = e.kind === "p" ? playerOf(state, e.id) : null;
      if (!player) {
        // a ladder player or a creator: a body of their own for the game (as ranked's own ghosts)
        const id = e.kind === "r" ? e.id : 2000000 + (W.hash(`${p.id}:${team}:${seat}`) % 900000);
        player = deps.makeGhost({ id, name: String(e.name || "Player").slice(0, 20), rating: Math.round(R.clamp(want, 40, 99)), age: 21 });
      }
      const points = Math.round((want - deps.effRating(player)) * 10) / 10;
      const car = safe("botCarFor", () => carFor(player, team, points, club, team === 0, diff, seat, 0), null);
      if (!car) throw new Error("botCarFor gave nothing");
      const display = team ? clans?.orange.gameNames[seat] : clans?.blue.gameNames[1+p.mates.indexOf(e)];
      const name = String(display && display !== e.name ? display : car.name || e.name || "Bot").slice(0, 32);
      cars.push({ ...car, name });
      bots.push({ key: e.key, id: e.id, name, team, rating: Math.round(want * 10) / 10, entry: e });
      ratings.push(Math.round(want * 10) / 10);
    };
    try {
      let seat = 1;
      for (const e of p.mates) if (!(e.kind === "p" && friends.has(e.id))) carOf(e, 0, seat++, home);
      let oseat = 0;
      for (const e of p.opps) if (!(e.kind === "p" && friends.has(e.id))) carOf(e, 1, oseat++, away);
    } catch (e) {
      ctx.log.error("co-op: the bots could not be built:", e);
      return X.ERR("game");
    }
    const list = [...friends].map((pid) => {
      const f = s.friendOfPlayer(pid);
      // the name in the game: the clan-tag plugin's (with the tag), by the friend's side and seat
      const team = vs.has(pid) ? 1 : 0;
      const playerName = team ? clans?.orange.gameNames[p.opps.findIndex((e) => e.kind === "p" && e.id === pid)] : clans?.blue.gameNames[1 + p.mates.findIndex((e) => e.kind === "p" && e.id === pid)];
      return { id: f.id, pid, name: f.name, team, playerName };
    });
    p.started = true;
    p.found = true;
    p.failed = false;
    p.coop = { stage: "game", msg: "", friends: list.map((f) => f.pid), bots: bots.map(({ entry, ...b }) => b) };
    // the opponents may give up, as in every ranked match (Wingzxyy: 7:1 in co-op and they played on)
    // (not with a friend on the other team: a person never gives up for them)
    if (deps.forfeit && !vs.size) safe("coop forfeit", () => deps.forfeit(state, d, p, bots.filter((b) => b.team === 1)));
    ctx.log.info(`ranked ${R.MODE_KEYS[p.mode]} co-op: ${u ? u.name : "?"} ${vs.size ? "against" : "with"} ${list.map((f) => f.name).join(", ")}, bots ${ratings.join("/")}`);
    const id = p.id;
    // the bots who are career players: their titles over their cars (the coop plugin writes the titles file)
    const pids = bots.map((b) => Number(b.id)).filter((x) => Number.isInteger(x) && x > 0);
    // our scoreboard: this start goes around the game's playMatch (whose match start sends the board of a ranked
    // fixture), so without this both PCs showed Rocket League's own one. Sent before the coop plugin's start, which
    // hands this PC's board on to the friends (its hostBoard)
    safe("coop board", () => {
      const bm = ctx.services.has("bm-plugin") ? ctx.services.get("bm-plugin") : null;
      const side = (c) => (c && c.name ? { name: c.name, tag: c.tag } : null);
      if (bm && typeof bm.sendRankedBoard === "function") bm.sendRankedBoard({ mode: p.mode, people: deps.boardPeople ? deps.boardPeople(state, p) : [], ...(deps.rankParts || {}), clans: { blue: side(clans && clans.blue), orange: side(clans && clans.orange) } });
    });
    Promise.resolve(s.startMatch({ id, mode: p.mode, friends: list.map((f) => ({ id: f.id, name: f.name, team: f.team, playerName: f.playerName })), playerName: clans?.blue.gameNames[0], clanNames: clans?.clanNames, clanScored: clans?.clanScored, blueName: clans?.blue.name, orangeName: clans?.orange.name, cars, seconds: 300, pids })).then(
      (r) => deps.started(id, r || { ok: false, why: "error" }),
      (e) => deps.started(id, { ok: false, why: (e && e.message) || "error" })
    );
    return { ok: true, started: true, coop: true };
  }

  /**
   * The plugin's scoreboard (coop plugin, readResult) as ranked's result: { won, score, ot, line, lines }.
   * names: pid -> name in the career; the bots by the names RLBot gave them.
   */
  function resultOf(state, p, ev) {
    const u = userOf(state);
    const friends = (p.coop && p.coop.friends) || [];
    const vs = new Set([...humansOf(state, p)].filter(([, team]) => team === 1).map(([pid]) => pid));
    const s = v2();
    const lineOf = (x, id, name, me) => ({ id, me: !!me, name, score: Number(x && x.score) || 0, goals: Number(x && x.goals) || 0, assists: Number(x && x.assists) || 0, saves: Number(x && x.saves) || 0, shots: Number(x && x.shots) || 0 });
    const mine = [];
    const theirs = [];
    if (u) mine.push(lineOf(ev.me, u.id, u.name, true));
    for (const pid of friends) {
      const f = s ? s.friendOfPlayer(pid) : null;
      const x = f ? (ev.friends || {})[f.id] : null;
      const pl = playerOf(state, pid);
      (vs.has(pid) ? theirs : mine).push(lineOf(x, pid, pl ? pl.name : "?", false));
    }
    // the bots by the names RLBot gave them (the same name twice: the first one not taken yet)
    const left = (ev.bots || []).slice();
    const take = (team, name) => {
      const i = left.findIndex((b) => b.team === team && b.name === name);
      return i >= 0 ? left.splice(i, 1)[0] : null;
    };
    const keyOf = new Map(((p.coop && p.coop.bots) || []).map((b, i) => [`${b.team}:${b.key}:${i}`, b]));
    const botFor = (e, team) => {
      for (const [k, b] of keyOf) if (k.startsWith(`${team}:${e.key}:`)) {
        keyOf.delete(k);
        return take(team, b.name);
      }
      return take(team, e.name);
    };
    for (const e of p.mates) {
      if (e.kind === "p" && friends.includes(e.id)) continue;
      mine.push(lineOf(botFor(e, 0), e.id, e.name || "?", false));
    }
    for (const e of p.opps) if (!(e.kind === "p" && vs.has(e.id))) theirs.push(lineOf(botFor(e, 1), e.id, e.name || "?", false));
    const all = [...mine, ...theirs];
    const best = all.reduce((a, b) => (b.score > (a ? a.score : -1) ? b : a), null);
    const winners = ev.won ? mine : theirs;
    const mvp = !!(best && best.me && winners.includes(best));
    const me = mine[0] || null;
    return {
      won: !!ev.won,
      score: [Number(ev.score[0]) || 0, Number(ev.score[1]) || 0],
      ot: !!ev.ot,
      how: "rl",
      line: me ? { goals: me.goals, assists: me.assists, saves: me.saves, shots: me.shots, mvp } : null,
      lines: { mine: mine.slice(0, 3), theirs: theirs.slice(0, 3) },
      forfeit: null,
    };
  }

  const avgOf = (list) => {
    const xs = list.map(Number).filter((x) => Number.isFinite(x) && x > 0);
    return xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0;
  };
  /** each friend's part of the counted result, to their hub */
  function sendResults(state, d, p, res, r, before) {
    const s = v2();
    if (!s) return;
    const w = world(state, d);
    const vs = new Set([...humansOf(state, p)].filter(([, team]) => team === 1).map(([pid]) => pid));
    const hostSide = avgOf([p.userMmr, ...p.mates.map((e) => e.mmr)]);
    const oppSide = avgOf(p.opps.map((e) => e.mmr));
    for (const pid of (p.coop && p.coop.friends) || []) {
      const st = W.statsOf(w, "p" + pid, p.mode);
      const after = st ? st.mmr : before[pid] || 0;
      const rk = R.rankOf(after, p.mode);
      // a friend on the other team sees it from their side: their team first, their win when the host lost
      const flip = vs.has(pid);
      const side = (list, team) => (list || []).map((l) => ({ ...l, team: flip ? 1 - team : team, you: l.id === pid }));
      const lines = [...side(r.lines && r.lines.mine, 0), ...side(r.lines && r.lines.theirs, 1)].sort((a, b) => a.team - b.team);
      const score = Array.isArray(res.score) ? (flip ? [res.score[1], res.score[0]] : res.score) : res.score;
      safe("coop result", () =>
        s.sendResult(pid, { match: p.id, mode: p.mode, won: flip ? !res.won : !!res.won, score, ot: !!res.ot, mmr: { before: before[pid] || after, after, delta: Math.round(after - (before[pid] || after)), tier: rk.i, div: rk.div, placed: true }, lines, teamMmr: flip ? oppSide : hostSide, oppMmr: flip ? hostSide : oppSide })
      );
    }
  }

  /** the friends' MMR before the result (for their screens) */
  function mmrBefore(state, d, p) {
    const w = world(state, d);
    const out = {};
    for (const pid of (p.coop && p.coop.friends) || []) {
      const st = W.statsOf(w, "p" + pid, p.mode);
      out[pid] = st ? st.mmr : 0;
    }
    return out;
  }

  return { isCoop, isCoopId, coopMates, humansOf, skipKeys, candidates, linked, invite, onParty, closed, queueCheck, mateStates, phase, play, resultOf, sendResults, mmrBefore, svc: v2 };
};
