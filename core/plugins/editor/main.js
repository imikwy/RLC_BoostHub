"use strict";

const crypto = require("crypto");
const E = require("./logic");
const C = require("./clubs");
const PICS = require("./pictures");
const P = require("./people");

/**
 * Editor (main process): the window asks for teams and players and changes one value at a time; every change is
 * saved at once. The game's own data is changed in place, the way the game keeps it (logic.applyPlayer).
 * Clubs (clubs.js): name, tag, colours, logo, transfers, new clubs and closing one, in the running career.
 */
/** the reason the relations keep for a change in the editor (wellbeing shows it in plain words) */
const WHY_CHEM = "editor: set by hand";
/** a logo at most (the game's own limit for a picture of the world editor) */
const MAX_LOGO = 716800;

module.exports = function activate(ctx) {
  const on = (state) => !!state && Array.isArray(state.players) && Array.isArray(state.teams) && ctx.game.runsFor(state) && ctx.settings.get("enabled") !== false;
  const current = () => {
    const state = ctx.game.state();
    if (!on(state)) throw new Error("editor:career");
    return state;
  };
  const isManager = (state) => ctx.game.careerType(state) === "manager";
  /** per career: { originals: { [clubId]: what it was before }, closing: [{ id, since, waits }] } */
  const store = ctx.store.define({ version: 1, defaults: () => ({ originals: {}, closing: [] }) });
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
  const playerOut = (p) => ({
    id: p.id,
    name: p.name,
    teamId: p.teamId,
    isUser: !!p.isUser,
    retired: !!p.retired,
    rating: Number(p.rating) || 0,
    potential: Number(p.potential) || 0,
    age: Number(p.age) || 0,
    form: Number(p.form) || 0,
    morale: Math.round(Number(p.morale) || 0),
    followers: Math.round(Number(p.followers) || 0),
    nation: p.nation || null,
    wage: Math.round(Number(p.wage) || 0),
    contractSeasons: Number(p.contractSeasons) || 0,
    role: p.squadRole === "sub" ? "sub" : "starter",
    out: P.outFor(ctx.game.state(), p),
    xp: p.isUser && typeof p.strengthProgress === "number" ? Math.round(p.strengthProgress * 1000) : null,
    season: E.statsOf(p.season),
    career: E.statsOf(p.career),
    // his ranked MMR per mode, when ranked runs in this career (never the user's: that one is the "ranked" action)
    ranked: p.isUser ? null : mmrsOf(p.id),
  });
  /** another player's ranked MMR: { [mode]: { mmr, tier, div } } or null */
  const mmrsOf = (id) => {
    const r = ctx.services.has("ranked") ? ctx.services.get("ranked") : null;
    try {
      return r && typeof r.playerMmrs === "function" ? r.playerMmrs(id) : null;
    } catch (e) {
      return null;
    }
  };
  /** the user's team-mates with their chemistry with him (the relations both ways in ctx.career, -100..100) */
  const matesOut = (state) => {
    if (isManager(state)) return [];
    const uid = state.userPlayerId;
    return E.matesOf(state)
      .map((p) => ({ id: p.id, name: p.name, rating: Number(p.rating) || 0, chem: E.chemistry(ctx.career.score(uid, p.id), ctx.career.score(p.id, uid)) }))
      .sort((a, b) => b.rating - a.rating || a.name.localeCompare(b.name));
  };
  const teamOut = (t) => {
    const data = store.get(ctx.game.state());
    const wait = (data.closing || []).find((c) => c.id === t.id) || null;
    return {
      id: t.id,
      name: t.name,
      abbrev: t.abbrev || null,
      region: t.region || null,
      logo: t.logo || null,
      colors: Array.isArray(t.colors) ? t.colors.slice(0, 2) : [],
      budget: Math.round(Number(t.budget) || 0),
      followers: Math.round(Number(t.followers) || 0),
      wageBudget: Math.round(Number(t.wageBudget) || 0),
      coach: (t.manager && t.manager.name) || null,
      players: (t.playerIds || []).length,
      changed: !!(data.originals && data.originals[t.id]),
      closing: wait ? { event: wait.waits || "" } : null,
    };
  };

  ctx.actions.register("teams", () => {
    const state = current();
    const user = state.players.find((p) => p.id === state.userPlayerId);
    const teams = state.teams.filter(C.isOpen).map(teamOut).sort((a, b) => a.name.localeCompare(b.name));
    return {
      ok: true,
      teams,
      own: user ? user.teamId : state.userTeamId,
      free: state.players.filter((p) => p && p.teamId === -1 && !p.retired).length,
      manager: isManager(state),
      wallet: state.wallet && typeof state.wallet.balance === "number" ? Math.round(state.wallet.balance) : null,
      user: user ? playerOut(user) : null,
      mates: matesOut(state),
      // "World plus" runs: its "My world" (your own orgs and staff) opens from here
      worldPlus: !!ctx.services.get("world-plus"),
      regions: P.regionList(state, store.get(state)),
      nations: P.nations(state),
      removed: P.removed(state),
      // the coach's trust in a player, the board's warnings of a manager
      trust: !isManager(state) && typeof state.trust === "number" ? Math.round(state.trust) : null,
      strikes: isManager(state) && typeof state.strikes === "number" ? state.strikes : null,
      closed: state.teams.filter((t) => C.isClub(t) && t.rlcClosed).map((t) => ({ id: t.id, name: t.name, on: t.rlcClosed.on || null, region: t.rlcClosed.region || null })),
      maxSquad: gameParts().max,
    };
  });

  // ------------------------------------------------------------------ clubs (clubs.js) with the game's own parts

  const league = (name) => {
    const f = ctx.game.get("league", name);
    return typeof f === "function" ? f : null;
  };
  const service = (id) => (ctx.services.has(id) ? ctx.services.get(id) : null);
  function gameParts() {
    const completeTransfer = league("completeTransfer");
    const make = league("makePlayer");
    const used = league("usedNamesSet");
    const pool = league("nationPool");
    const undraw = league("undrawEvent");
    const redraw = league("drawDueEvents");
    const wp = service("world-plus");
    const max = Number(ctx.game.get("league", "ROSTER_MAX"));
    const rand = (key) => ctx.career.rand(`editor:${key}`);
    return {
      max: max > 0 ? max : C.MAX_SQUAD,
      ready: !!completeTransfer,
      transfer: (state, p, from, to, seasons, wage) => completeTransfer(state, p, from, to, 0, seasons, wage, rand(`move:${p.id}:${to ? to.id : -1}:${state.currentDate}`)),
      join: league("joinFreeAgentClub"),
      lineup: league("autoLineup"),
      wageFor: league("wageFor"),
      manager: league("newClubManager"),
      make: make
        ? (state, o) => {
            const r = rand(`new:${o.id}:${o.name}`);
            const nations = pool ? pool(state, o.region) : null;
            const nation = Array.isArray(nations) && nations.length ? nations[Math.floor(r() * nations.length) % nations.length] : null;
            return make(r, used ? used(state) : new Set(state.players.map((p) => p && p.name)), { id: o.id, name: o.name, teamId: o.teamId, age: o.age, rating: o.rating, nation });
          }
        : null,
      undraw: undraw && redraw ? undraw : null,
      redraw,
      // World plus draws crests and lets clubs past the 16th play a qualifier
      crest: wp && wp.crest ? (t) => wp.crest(t) : null,
      wearsCrest: wp && wp.wearsCrest ? (t) => wp.wearsCrest(t) : null,
      qualifier: !!wp,
      // cups of the tournaments plugin, the Esports World Cup
      busy: (state, id) => {
        for (const s of [service("tournaments"), service("events-engine")]) {
          const name = s && typeof s.clubBusy === "function" ? s.clubBusy(state, id) : null;
          if (name != null) return name;
        }
        return null;
      },
      gone: (state, id) => {
        const s = service("tournaments");
        if (s && typeof s.clubGone === "function") s.clubGone(state, id);
      },
    };
  }

  // the game's AI signs players for every club: not for a closed one
  if (ctx.hooks.has("league:aiManages")) ctx.hooks.around("league:aiManages", (next, state, t, ...rest) => (t && t.rlcClosed ? false : next(state, t, ...rest)));
  ctx.events.on("game:day-advanced", ({ state }) => {
    if (!state || !ctx.game.runsFor(state) || !store.has(state)) return;
    const data = store.get(state);
    P.newcomers(state, data);
    if (!data.closing || !data.closing.length) return;
    for (const t of C.closeDue(state, data, gameParts())) {
      ctx.log.info(`editor: ${t.name} closed`);
      ctx.ui.push("clubClosed", { name: t.name });
    }
  });

  /** one change of the clubs: the answer for the window; saved at once */
  function clubAction(name, run) {
    ctx.actions.register(name, (q) => {
      const state = current();
      const g = gameParts();
      if (!g.ready) return { ok: false, error: "game", message: { de: "Diese Spielversion kann das nicht.", en: "This game version cannot do that." } };
      const r = run(state, store.get(state), q || {}, g);
      if (!r.ok) return r;
      const out = { ok: true };
      if (r.team) Object.assign(out, { teamId: r.team.id, name: r.team.name });
      for (const k of ["signed", "back", "fresh", "waits", "closed", "own", "also"]) if (r[k] !== undefined) out[k] = r[k];
      if (r.player) Object.assign(out, { player: playerOut(r.player), to: r.to ? r.to.name : null, from: r.from ? r.from.name : null, swap: r.swap ? r.swap.name : null });
      ctx.log.info(`editor: ${name} ${JSON.stringify(out)}`);
      ctx.events.emit("editor:clubs", { state, kind: name, teamId: out.teamId == null ? null : out.teamId });
      return saved(out);
    });
  }
  clubAction("club.edit", (state, data, q, g) => C.editClub(state, data, { id: q.id, name: q.name, tag: q.tag, colors: q.colors }, g));
  clubAction("club.reset", (state, data, q) => C.resetClub(state, data, q.id));
  /** a picture (PNG data URL, made small by the window) as the club's logo, kept where the game's world editor keeps its own */
  function picture(url) {
    if (typeof url !== "string" || url.length > MAX_LOGO || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(url)) return null;
    const w = ctx.game.get("main", "worlds");
    const art = typeof w === "function" ? w() : null;
    if (!art || typeof art.materialize !== "function") return null;
    const key = crypto.createHash("sha1").update(url).digest("hex").slice(0, 20);
    art.materialize({ [key]: url });
    return "custom:" + key;
  }
  const NO_PICTURE = { ok: false, error: "picture", message: { de: "Dieses Bild geht nicht.", en: "That picture does not work." } };
  clubAction("club.logo", (state, data, q, g) => {
    const t = state.teams.find((x) => x && x.id === Number(q.id));
    // no picture: a drawn crest in the club's colours (World plus), else the game shows the tag
    const logo = q.url ? picture(q.url) : t && g.crest ? g.crest(t) : null;
    return q.url && !logo ? NO_PICTURE : C.editClub(state, data, { id: q.id, logo }, g);
  });
  clubAction("club.transfer", (state, data, q, g) => {
    const r = C.transfer(state, q, g);
    if (r.ok) ctx.career.remember({ type: "editor.transfer", text: `${r.player.name} moved from ${r.from ? r.from.name : "free agency"} to ${r.to ? r.to.name : "free agency"} (editor)`, players: [r.player.id].concat(r.swap ? [r.swap.id] : []), teams: [r.from, r.to].filter(Boolean).map((x) => x.id) });
    return r;
  });
  /** a new club here and, when asked, in "My world" too (for new careers) */
  function create(state, q, g) {
    const logo = q.url ? picture(q.url) : null;
    if (q.url && !logo) return NO_PICTURE;
    return C.createClub(state, { ...q, logo }, g);
  }
  clubAction("club.create", (state, data, q, g) => {
    const r = create(state, q, g);
    const wp = service("world-plus");
    if (!r.ok || !q.also || !wp || typeof wp.saveOwnOrg !== "function") return r;
    // "My world" keeps it for new careers too (the same form, the same checks)
    const own = wp.saveOwnOrg({ name: r.team.name, tag: r.team.abbrev, region: r.team.region, colors: r.team.colors, coach: q.coach, roster: q.roster });
    if (!own || !own.ok) ctx.log.info(`editor: not in "My world": ${own && own.error}`);
    return { ...r, also: !!(own && own.ok) };
  });
  clubAction("club.coach", (state, data, q) => {
    const t = state.teams.find((x) => C.isOpen(x) && x.id === Number(q.id));
    const name = String(q.name || "").replace(/\s+/g, " ").trim().slice(0, 24);
    if (!t || !t.manager || (isManager(state) && t.id === state.userTeamId)) return { ok: false, error: "team", message: { de: "Dieser Club hat keinen Coach.", en: "This club has no coach." } };
    if (!name) return { ok: false, error: "name", message: { de: "Der Coach braucht einen Namen.", en: "The coach needs a name." } };
    t.manager.name = name;
    return { ok: true, team: t };
  });
  // a player: name, nation, role, injury; new players, and players taken out of the career
  clubAction("player.change", (state, data, q, g) => P.change(state, q, g));
  clubAction("player.create", (state, data, q, g) => P.create(state, q, g));
  clubAction("player.remove", (state, data, q, g) => P.remove(state, q.id, g));
  clubAction("player.back", (state, data, q) => P.back(state, q.id));
  /** a whole region stronger or weaker */
  ctx.actions.register("region.set", (q) => {
    const state = current();
    const r = P.shiftRegion(state, store.get(state), String((q && q.region) || ""), Number(q && q.value));
    if (!r.ok) return r;
    ctx.log.info(`editor: region ${r.region} ${r.shift > 0 ? "+" : ""}${r.shift} (${r.count} players)`);
    return saved({ ...r, regions: P.regionList(state, store.get(state)) });
  });
  clubAction("club.close", (state, data, q, g) => C.closeClub(state, data, q.id, g));
  clubAction("club.keep", (state, data, q) => C.keepClub(state, data, q.id));
  clubAction("club.reopen", (state, data, q, g) => C.reopenClub(state, q.id, g));
  // "My world" (World plus) puts one of its orgs into the running career through here
  ctx.services.provide("editor", {
    /** a new club in the loaded career, as club.create: { ok, name, signed ... } or { ok: false, message, vars } */
    addClub(q) {
      if (!on(ctx.game.state())) return { ok: false, error: "career", message: { de: "Lade zuerst eine Karriere.", en: "Load a career first." } };
      if (ctx.game.matchRunning()) return { ok: false, error: "match", message: { de: "Nicht während einer Partie.", en: "Not during a match." } };
      const state = current();
      const g = gameParts();
      const r = g.ready ? create(state, { ...q, url: null }, g) : { ok: false, error: "game", message: { de: "Diese Spielversion kann das nicht.", en: "This game version cannot do that." } };
      if (!r.ok) return r;
      ctx.log.info(`editor: ${r.team.name} joins the career from "My world"`);
      ctx.events.emit("editor:clubs", { state, kind: "club.create", teamId: r.team.id });
      return saved({ ok: true, teamId: r.team.id, name: r.team.name, signed: r.signed });
    },
    ready: () => on(ctx.game.state()) && gameParts().ready,
  });
  // a logo picked inside Rocket League: the newest pictures of this PC (pictures.js)
  let electron = null;
  try {
    electron = require("electron");
  } catch (e) {
    /* tests: no pictures */
  }
  const app = electron && electron.app;
  const pics = PICS.create({
    nativeImage: electron && electron.nativeImage,
    dirs: () =>
      app
        ? ["downloads", "desktop", "pictures"].map((k) => {
            try {
              return app.getPath(k);
            } catch (e) {
              return "";
            }
          })
        : [],
  });
  ctx.actions.register("pictures", () => pics.list());
  ctx.actions.register("picture", (q) => pics.read(q && q.id));
  /** the players of a club to swap with (never the user) */
  ctx.actions.register("club.squad", (q) => {
    const state = current();
    const t = state.teams.find((x) => C.isOpen(x) && x.id === Number(q && q.id));
    return { ok: !!t, players: t ? C.squadOf(state, t).filter((p) => !p.isUser).map((p) => ({ id: p.id, name: p.name, rating: Number(p.rating) || 0 })).sort((a, b) => b.rating - a.rating) : [] };
  });
  // ranked (player careers): your MMR per mode, set by hand (ranked's service does it, its data stays its own)
  const rankedSvc = () => (ctx.services.has("ranked") ? ctx.services.get("ranked") : null);
  ctx.actions.register("ranked", () => {
    const r = rankedSvc();
    return r && typeof r.userMmrs === "function" ? r.userMmrs() : null;
  });
  ctx.actions.register("rankedSet", (q) => {
    const r = rankedSvc();
    if (!r || typeof r.setUserMmr !== "function") return { ok: false };
    const out = r.setUserMmr(Number(q && q.mode), Number(q && q.mmr));
    return out ? { ok: true, ...out } : { ok: false };
  }, { saves: true });
  ctx.actions.register("rankedRule", (q) => {
    const r = rankedSvc();
    if (!r || typeof r.setRule !== "function") return { ok: false };
    const v = r.setRule(String((q && q.key) || ""), Number(q && q.value));
    return v == null ? { ok: false } : { ok: true, value: v };
  });
  ctx.actions.register("players", (q) => {
    const state = current();
    const id = Number(q && q.teamId);
    const list = state.players.filter((p) => p && !p.retired && p.teamId === id).map(playerOut);
    return { ok: true, players: list.sort((a, b) => Number(b.isUser) - Number(a.isUser) || b.rating - a.rating || a.name.localeCompare(b.name)).slice(0, 200) };
  });
  /** players of every team (and free agents) by name: { players: [...with team] } */
  ctx.actions.register("search", (q) => {
    const state = current();
    const teamName = (id) => {
      const t = state.teams.find((x) => x && x.id === id);
      return t ? t.abbrev || t.name : null;
    };
    return { ok: true, players: E.search(state.players, String((q && q.q) || ""), 40).map((p) => Object.assign(playerOut(p), { team: p.teamId === -1 ? null : teamName(p.teamId) })) };
  });
  ctx.actions.register("player", (q) => {
    const p = current().players.find((x) => x && !x.retired && x.id === Number(q && q.id));
    return p ? { ok: true, player: playerOut(p) } : { ok: false, error: "player" };
  });
  ctx.actions.register("set", (q) => {
    const state = current();
    const kind = q && q.kind;
    const field = String((q && q.field) || "");
    // another player's ranked MMR (mmr1, mmr2, mmr3): ranked keeps it, its data stays its own
    const mode = kind === "player" && /^mmr[123]$/.test(field) ? Number(field.slice(3)) : 0;
    if (mode) {
      const p = state.players.find((x) => x && x.id === Number(q.id));
      const r = rankedSvc();
      const out = p && !p.isUser && r && typeof r.setPlayerMmr === "function" ? r.setPlayerMmr(p.id, mode, Number(q.value)) : null;
      if (!out) return { ok: false, error: "ranked" };
      return saved({ ok: true, player: playerOut(p) });
    }
    const v = E.valueFor(kind, field, q && q.value, { manager: isManager(state) });
    if (v == null) return { ok: false, error: "field" };
    if (kind === "player") {
      const p = state.players.find((x) => x && x.id === Number(q.id));
      if (!p || (field === "xp" && !p.isUser)) return { ok: false, error: "player" };
      E.applyPlayer(p, field, v);
      if (field === "rating" || field === "potential") P.byHand(store.get(state), p);
      ctx.log.info(`editor: ${p.name} ${field} = ${v}`);
      return saved({ ok: true, player: playerOut(p) });
    }
    if (kind === "team") {
      const t = state.teams.find((x) => C.isOpen(x) && x.id === Number(q.id));
      if (!t) return { ok: false, error: "team" };
      t[field] = v;
      ctx.log.info(`editor: ${t.name} ${field} = ${v}`);
      return saved({ ok: true, team: teamOut(t) });
    }
    if (kind === "chem") {
      // both relations move (what the user thinks of the mate and the other way), so the average is the new value
      const mate = isManager(state) ? null : E.matesOf(state).find((x) => x.id === Number(q.id));
      if (!mate) return { ok: false, error: "mate" };
      const uid = state.userPlayerId;
      const a = ctx.career.score(uid, mate.id);
      const b = ctx.career.score(mate.id, uid);
      const [na, nb] = E.chemSplit(a, b, v);
      const step = (x) => Math.round(x * 10) / 10; // the relations keep one decimal
      ctx.career.relate(uid, mate.id, step(na - a), WHY_CHEM);
      ctx.career.relate(mate.id, uid, step(nb - b), WHY_CHEM);
      const chem = E.chemistry(ctx.career.score(uid, mate.id), ctx.career.score(mate.id, uid));
      ctx.log.info(`editor: chemistry with ${mate.name} = ${chem}`);
      return saved({ ok: true, mate: matesOut(state).find((x) => x.id === mate.id) || null });
    }
    if (kind === "career") {
      if (typeof state[field] !== "number") return { ok: false, error: "field" };
      state[field] = v;
      ctx.log.info(`editor: ${field} = ${v}`);
      return saved({ ok: true, [field]: v });
    }
    if (kind === "wallet") {
      if (!state.wallet || typeof state.wallet !== "object") return { ok: false, error: "wallet" };
      state.wallet.balance = v;
      ctx.log.info(`editor: wallet = ${v}`);
      return saved({ ok: true, wallet: v });
    }
    return { ok: false, error: "kind" };
  });

  ctx.log.info("Editor ready");
};
