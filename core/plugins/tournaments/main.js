"use strict";

const T = require("./logic");
const C = require("./circuit");
const MIX = require("./mixed");
const SEASON = require("./season");
const { addDays } = require("../ewc/engine").dates;

/**
 * Hosted tournaments (main process).
 *
 * The user's org (manager) or the user as a player (with his own money) hosts tournaments. Everything that is
 * decided lives in logic.js; this part talks to the game:
 *  - the game's daily event pass (league progressEvents) starts tournaments and runs their stages with the
 *    multi-stage runner of the events engine (core/plugins/ewc/engine.js). Matches are ordinary fixtures of the
 *    game, marked `rlcEvent` (owner "tournaments"): the user's matches are real match days, the others are
 *    simulated by the game. National teams (World Cup preset) are played with our own series model.
 *  - 1v1 and 2v2: the game can play them (its own RLCS 1v1/2v2 events do); our fixtures carry the team size and
 *    four hooks make the game use it: teamSizeOf, lineupFor, sideLineup and teamStrength (no short-handed
 *    penalty for a planned 1v1/2v2). Without those game functions (or with the setting "always simulate") the
 *    tournament's matches are simulated by our own model and the window says so.
 *  - drafted rosters (mixed.js: the Captains Draft, All-Stars, nations ...): the fixture is between the clubs that
 *    carry the two teams, the same hooks put the drafted players in the line-ups.
 *  - money, mails, news, posts, memory, relations, condition through ctx.career (and y-social's "y-posts").
 */
module.exports = function activate(ctx) {
  const store = ctx.store.define({ version: T.STORE_VERSION, defaults: T.newData });
  const G = (name) => ctx.game.get("league", name);
  const fn = (name) => (typeof G(name) === "function" ? G(name) : null);
  const on = (state) => !!state && Array.isArray(state.teams) && ctx.settings.get("enabled", state) !== false;
  const isManager = (state) => !!state && ctx.game.careerType(state) === "manager";
  const NATION_BASE = 90000;
  const safe = (what, f, fallback) => {
    try {
      return f();
    } catch (e) {
      ctx.log.warn(`${what}:`, e && e.message ? e.message : e);
      return fallback;
    }
  };

  // ------------------------------------------------------------------ the events engine (ewc's service when it runs)

  let calendarOff = null;
  function hookCalendar() {
    if (calendarOff) return;
    const svc = ctx.services.get("events-engine");
    if (svc && typeof svc.addCalendar === "function") calendarOff = svc.addCalendar("tournaments", (state) => (on(state) ? calendarAll(state, store.get(state)) : []));
  }
  hookCalendar();
  ctx.events.on("services:provided", ({ name }) => {
    if (name === "events-engine") hookCalendar();
  });
  /** other plugins' events (the EWC ...) for the clash check */
  function pluginEvents(state) {
    const svc = ctx.services.get("events-engine");
    if (!svc || typeof svc.calendar !== "function") return [];
    return safe("calendar", () => svc.calendar(state).filter((e) => e.owner !== "tournaments").map((e) => ({ id: `p${e.owner}:${e.id}`, kind: e.owner, name: e.name, startDate: e.startDate, endDate: e.endDate, big: true, source: "plugin" })), []);
  }

  // ------------------------------------------------------------------ texts in the game's language

  const lang = () => safe("language", () => (ctx.game.language && ctx.game.language()) || "en", "en");
  function say(text, vars) {
    if (text == null) return "";
    if (typeof text === "string") return T.fill(text, vars);
    // ctx.t: every language of the game (de/en as written, the others from the language packs)
    if (typeof ctx.t === "function") return ctx.t(text, vars, lang());
    if (lang() === "de") return T.fill(text.de, vars);
    return T.fill(text.en, vars);
  }
  const money = (n) => {
    const f = fn("fmtMoney");
    try {
      return f ? f(Math.round(n)) : `$${Math.round(n).toLocaleString("en-US")}`;
    } catch (e) {
      return `$${Math.round(n)}`;
    }
  };
  const date = (d) => {
    const f = fn("pressDate");
    try {
      return f ? f(d) : d;
    } catch (e) {
      return d;
    }
  };
  const ordinal = (n) => {
    if (lang() === "de") return `${n}.`;
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  const STAGE = {
    qualifier: { de: "Qualifikation", en: "Qualifier" },
    group: { de: "Gruppe", en: "Group" },
    swiss: { de: "Swiss", en: "Swiss" },
    upper: { de: "Upper Bracket", en: "Upper bracket" },
    lower: { de: "Lower Bracket", en: "Lower bracket" },
    r32: { de: "Sechzehntelfinal", en: "Round of 32" },
    r16: { de: "Achtelfinal", en: "Round of 16" },
    quarter: { de: "Viertelfinal", en: "Quarter-final" },
    semi: { de: "Halbfinal", en: "Semi-final" },
    third: { de: "Spiel um Platz 3", en: "Third place match" },
    final: { de: "Final", en: "Final" },
    ladder: { de: "Gauntlet", en: "Gauntlet" },
    lives: { de: "Leben", en: "Lives" },
    clash: { de: "Duell", en: "Clash" },
  };
  const FORMAT = {
    se: { de: "K.-o.", en: "knockout" },
    de: { de: "Double Elimination", en: "double elimination" },
    groups: { de: "Gruppen und Playoffs", en: "groups and playoffs" },
    swiss: { de: "Swiss und Playoffs", en: "Swiss and playoffs" },
    open: { de: "Open-Qualifikation, Swiss, Playoffs", en: "open qualifier, Swiss, playoffs" },
    league: { de: "Jeder gegen jeden", en: "round robin" },
    ladder: { de: "Gauntlet", en: "gauntlet" },
    lives: { de: "zwei Leben, jede Runde neu ausgelost", en: "two lives, a new draw every round" },
    lives3: { de: "drei Leben, jede Runde neu ausgelost", en: "three lives, a new draw every round" },
    clash: { de: "Region gegen Region", en: "region against region" },
    "groups-ladder": { de: "Gruppen und Gauntlet", en: "groups and a gauntlet" },
    qualifier: { de: "Open-Qualifikation (K.-o.)", en: "open qualifier (knockout)" },
  };

  // ------------------------------------------------------------------ the career

  const teamOf = (state, id) => {
    if (id == null) return null;
    const t = (state.teams || []).find((x) => x && x.id === id);
    if (t) return t;
    const n = state.intl && Array.isArray(state.intl.nations) ? state.intl.nations.find((x) => x && x.id === id) : null;
    return n || null;
  };
  const playerOf = (state, id) => (state.players || []).find((p) => p && p.id === id) || null;
  const userPlayer = (state) => (state.mode === "player" ? playerOf(state, state.userPlayerId) : null);
  const userTeam = (state) => {
    const t = teamOf(state, state.userTeamId);
    return t && !t.national ? t : null;
  };

  /** the host: the user's club (manager, or the club of the player), the player's own name as a free agent */
  function hostOf(state) {
    const team = userTeam(state);
    const p = userPlayer(state);
    const manager = isManager(state);
    return {
      teamId: team ? team.id : null,
      playerId: p ? p.id : null,
      name: team ? team.name : p ? p.name : "Org",
      region: team ? team.region : p && p.region ? p.region : null,
      followers: Math.max(0, Number(team && team.followers) || 0) + (p ? Math.max(0, Number(p.followers) || 0) : 0),
      career: manager ? "manager" : "player",
      manager,
    };
  }

  /** the money the user can spend: the wallet (player) or the club budget (manager) */
  function funds(state) {
    if (isManager(state)) {
      const t = userTeam(state);
      return t ? Number(t.budget) || 0 : 0;
    }
    return Number(state.wallet && state.wallet.balance) || 0;
  }

  /** the career's money scale: real dollars, or the game's bigger "game money" */
  function moneyScale(state) {
    const real = fn("realMoney");
    if (real && safe("realMoney", () => real(state), false)) return 1;
    const ev = G("ev") && typeof G("ev") === "object" ? G("ev") : null;
    const prize = (ev && ev.PRIZE) || ctx.game.get("events", "PRIZE");
    const prizeReal = (ev && ev.PRIZE_REAL) || ctx.game.get("events", "PRIZE_REAL");
    try {
      const big = prize.worlds[0].money;
      const small = prizeReal.worlds[0].money;
      if (big > 0 && small > 0) return big / small;
    } catch (e) {
      /* default below */
    }
    return state && state.economy === "real" ? 1 : 100;
  }

  /** the templates that play like one of the game's RLCS events: their prize pool is that event's in this career */
  const RLCS_OF = { worlds: "worlds", major: "major", open: "open" };
  /**
   * The prize pool of the career's own RLCS event of this kind (the game's prize table, places 1 to 16; an Open by
   * the region's size), or 0 when the game has no such table.
   */
  function rlcsPot(state, kind) {
    const ev = G("ev") && typeof G("ev") === "object" ? G("ev") : null;
    const prizeFor = (ev && ev.prizeFor) || ctx.game.get("events", "prizeFor");
    if (typeof prizeFor !== "function") return 0;
    const real = moneyScale(state) === 1;
    const region = hostOf(state).region;
    let sum = 0;
    for (let place = 1; place <= 16; place++) sum += Number(safe("prizeFor", () => prizeFor(kind, place, { real, region }), 0)) || 0;
    return Math.round(sum);
  }
  /** a template's config in this career: RLCS-like templates take the game's RLCS pot */
  function presetFor(state, key, scale) {
    const cfg = T.presetConfig(key, scale);
    const pot = RLCS_OF[key] ? rlcsPot(state, RLCS_OF[key]) : 0;
    if (pot > 0) cfg.prize = pot;
    return cfg;
  }

  const smallHooks = ["league:teamSizeOf", "league:lineupFor", "league:sideLineup", "league:teamStrength"].every((id) => ctx.hooks.has(id));
  if (!smallHooks) ctx.log.warn("1v1/2v2: a game function for team sizes is missing, such tournaments are simulated");

  /** the user's own line-up for a 1v1/2v2 (the user's player is always in it in a player career) */
  function ownLineup(state, t, team) {
    const size = t.cfg.teamSize;
    const forced = [];
    if (state.mode === "player" && state.userPlayerId != null) forced.push(state.userPlayerId);
    for (const id of t.cfg.lineup || []) if (!forced.includes(id)) forced.push(id);
    return T.lineupOf(state, team, size, forced.filter((id) => (team.playerIds || []).includes(id)));
  }

  /** what logic.js asks about the career, for one tournament */
  function infoFor(state, t) {
    let cands = null;
    let nations = null;
    const list = () => {
      if (t && t.cfg.nations) return (nations = nations || T.nationCandidates(state, 3) || []);
      return (cands = cands || T.candidates(state, t ? t.cfg.teamSize : 3));
    };
    const byId = () => new Map(list().map((c) => [c.id, c]));
    let map = null;
    const host = hostOf(state);
    const hostTeamId = t ? t.host.teamId : host.teamId;
    const hostT = teamOf(state, hostTeamId);
    const region = (hostT && hostT.region) || host.region;
    let cal = null;
    return {
      cands: list,
      cand: (id) => (map = map || byId()).get(id) || null,
      name: (id) => {
        const mx = MIX.teamOf(t, id);
        if (mx) return mx.name;
        const x = teamOf(state, id);
        return x ? x.name : "?";
      },
      card: (id) => {
        const x = teamOf(state, id);
        const mx = MIX.teamOf(t, id);
        // a drafted team: its own name, no club crest (the club only carries it)
        if (mx) return { id, name: mx.name, abbrev: (mx.label || mx.name.replace(/^Team /, "")).slice(0, 3).toUpperCase(), logo: null, mixed: true, region: "", own: id === state.userTeamId, rank: null, level: mx.level, players: mx.players.map((pid) => (playerOf(state, pid) || { name: "?" }).name) };
        const c = (map = map || byId()).get(id);
        return x ? { id, name: x.name, abbrev: x.abbrev || "", logo: x.logo || null, region: x.region || "", own: id === state.userTeamId, rank: c ? c.rank : null, level: c ? c.level : null } : { id, name: "?", abbrev: "" };
      },
      rel: (id) => (hostTeamId != null ? safe("relation", () => Number(ctx.career.score(`club:${id}`, `club:${hostTeamId}`)) || 0, 0) : 0),
      hostFollowers: t && t.ai ? Math.max(0, Number(hostT && hostT.followers) || 0) : host.followers,
      hostRegion: region,
      busy: (id) => {
        const c = (map = map || byId()).get(id);
        cal = cal || T.seasonCalendar(state, pluginEvents(state));
        return T.busyOf(state, id, c ? c.region : null, t.startDate, t.endDate, cal, c ? c.rank : null);
      },
      lineup: (id) => {
        if (t.cfg.nations) {
          const c = (map = map || byId()).get(id);
          return c ? c.lineup.slice() : [];
        }
        const team = teamOf(state, id);
        if (!team) return [];
        return id === state.userTeamId ? ownLineup(state, t, team) : T.lineupOf(state, team, t.cfg.teamSize);
      },
      budget: () => funds(state),
      manager: isManager(state),
    };
  }

  // ------------------------------------------------------------------ what a tournament does to the career

  function relKey(x) {
    return typeof x === "number" ? x : String(x);
  }

  function effects(state, data) {
    const career = ctx.career;
    const host = hostOf(state);
    return {
      say,
      money,
      date,
      ordinal,
      stage: (s) => say(STAGE[s] || { de: s || "", en: s || "" }),
      format: (cfg) => say(FORMAT[cfg.format.type === "lives" && cfg.format.lives === 3 ? "lives3" : cfg.format.type === "groups" && cfg.format.playoff === "ladder" ? "groups-ladder" : cfg.format.type] || FORMAT.se),
      canPay: (amount) => funds(state) >= amount,
      pay: (amount, note) => (amount ? career.money(amount, note, state) : true),
      // a host's money: a club or org pays from its budget; brands, coaches and creators from their own pockets
      funderPay: (funder, amount) => {
        const team = funder && funder.teamId != null ? teamOf(state, funder.teamId) : null;
        if (team && !team.national && amount) team.budget = (Number(team.budget) || 0) + Math.round(amount);
      },
      mail: (title, body) => career.mail({ title, body }, state),
      news: (n) => career.news(Object.assign({ category: "club" }, n), state),
      post: (o) => safe("post", () => post(state, o), null),
      remember: (e) => safe("remember", () => career.remember(e), null),
      relate: (from, to, delta, why) => {
        if (to == null || !delta) return;
        safe("relate", () => career.relate(relKey(from), relKey(to), delta, why), null);
      },
      fans: (to, delta, why) => {
        if (to == null || !delta) return;
        safe("fans", () => career.relate("fans", relKey(to), delta, why), null);
      },
      note: (n) => {
        data.notes = data.notes || [];
        data.noteSeq = (data.noteSeq || 0) + 1;
        const note = Object.assign({ id: data.noteSeq, date: state.currentDate }, n);
        data.notes.push(note);
        if (data.notes.length > 20) data.notes.splice(0, data.notes.length - 20);
        safe("push", () => ctx.ui.push("note", note), null);
      },
      prize: (teamId, amount, t, place, aiHost) => {
        const mx = MIX.teamOf(t, teamId);
        if (mx) return mixedPrize(state, mx, amount, t);
        if (teamId >= NATION_BASE) return; // national teams: the money goes to their federations
        const team = teamOf(state, teamId);
        if (!team || !amount) return;
        team.budget = (Number(team.budget) || 0) + amount;
        if (teamId === state.userTeamId) {
          if (isManager(state)) safe("ledger", () => fn("ledgerMine") && fn("ledgerMine")(state, team, "prize", amount, t.name), null);
          else safe("prize share", () => fn("payPrizeShare") && fn("payPrizeShare")(state, { name: t.name }, team, place, amount), null);
        }
        if (aiHost != null) {
          const h = teamOf(state, aiHost);
          if (h) h.budget = (Number(h.budget) || 0) - amount;
        }
      },
      hostLoad: (k) => {
        const u = userPlayer(state);
        if (u) safe("nudge", () => career.nudge(u, { mind: -k, fatigue: 3 }, "tournaments: hosting and playing at once"), null);
      },
      hostFame: (mult, flop) => fame(state, mult, flop),
      wonOwn: () => {
        const u = userPlayer(state);
        if (u) {
          safe("nudge", () => career.nudge(u, { mind: 3 }, "tournaments: won the own tournament"), null);
          career.morale(u, 3);
        } else {
          const team = userTeam(state);
          for (const id of (team && team.playerIds) || []) {
            const p = playerOf(state, id);
            if (p && !p.retired) career.morale(p, 2);
          }
        }
      },
      board: (delta) => {
        if (isManager(state)) state.boardPressure = Math.max(0, (Number(state.boardPressure) || 0) + delta);
      },
      host,
    };
  }

  /** a drafted team's prize money: an equal share per player, to his club; the user's own player gets his in the wallet */
  function mixedPrize(state, mx, amount, t) {
    const share = Math.floor((amount || 0) / Math.max(1, mx.players.length));
    if (!share) return;
    for (const pid of mx.players) {
      if (state.mode === "player" && pid === state.userPlayerId) {
        ctx.career.money(share, t.name, state);
        continue;
      }
      const p = playerOf(state, pid);
      const team = p ? teamOf(state, p.teamId) : null;
      if (!team || team.national) continue;
      team.budget = (Number(team.budget) || 0) + share;
      if (team.id === state.userTeamId && isManager(state)) safe("ledger", () => fn("ledgerMine") && fn("ledgerMine")(state, team, "prize", share, t.name), null);
    }
  }

  /** followers for the host: a good event grows the org (and the hosting player), a flop costs a little */
  function fame(state, mult, flop) {
    const squeeze = fn("squeezeFollowers") || ((n) => n);
    const team = userTeam(state);
    const u = userPlayer(state);
    const grow = (f, base, share) => (flop ? -Math.round(f * 0.01) : Math.round((base + f * share) * mult));
    if (team && isManager(state)) {
      const f = Math.max(0, Number(team.followers) || 0);
      team.followers = Math.max(0, f + grow(f, 1500, 0.03));
    }
    if (u) {
      const f = Math.max(0, Number(u.followers) || 0);
      u.followers = Math.max(0, squeeze(f + grow(f, 800, 0.03)));
      if (team) team.followers = Math.max(0, (Number(team.followers) || 0) + grow(Number(team.followers) || 0, 400, 0.01));
    }
  }

  // ------------------------------------------------------------------ hosts the user can ask (someone else pays)

  const hostsOn = (state) => ctx.settings.get("hostRequests", state) !== false;
  const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
  const slug = (name) => String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x";
  /** the user in relations: his player in a player career, else his club */
  const userKeyOf = (state) => (!isManager(state) && state.userPlayerId != null ? state.userPlayerId : `club:${state.userTeamId}`);
  const dayNo = (d) => Math.round(Date.parse(String(d).slice(0, 10)) / 86400000);

  /** the game's own sponsors when the career has any (names only; their size is unknown, so mid-size) */
  function gameSponsors(state, team) {
    const raw = [].concat(Array.isArray(state.sponsors) ? state.sponsors : [], team && Array.isArray(team.sponsors) ? team.sponsors : []);
    return raw.map((s) => (typeof s === "string" ? { name: s } : s && s.name ? { name: String(s.name) } : null)).filter(Boolean).map((s) => ({ name: s.name, size: "mid" }));
  }

  /**
   * Who could host: the club (player career), the coach, brands (the game's sponsors, brands that signed for the
   * user's events, the season's brands), friendly orgs (relations from ctx.career, else the region's biggest clubs)
   * and creators. Each: { id, kind, name, cap, reach, rel, relKey, teamId? }
   */
  function hostList(state) {
    const scale = moneyScale(state);
    const team = userTeam(state);
    const me = userKeyOf(state);
    const rel = (from) => safe("relation", () => Number(ctx.career.score(from, me)) || 0, 0);
    const out = [];
    if (team && !isManager(state)) {
      // the club's view of its player: the relation, and the trust the game keeps for him
      const trust = Number(state.trust);
      const bonus = isFinite(trust) ? clampN((trust - 60) * 0.4, -20, 20) : 0;
      out.push({ id: "club", kind: "club", name: team.name, short: team.abbrev || team.name, cap: T.hostCap("club", { budget: team.budget, scale }), reach: Math.max(0, Number(team.followers) || 0), rel: clampN(rel(`club:${team.id}`) + bonus, -100, 100), relKey: `club:${team.id}`, teamId: team.id });
    }
    if (team) {
      let coach = null;
      if (!isManager(state)) coach = team.manager && team.manager.name ? { name: team.manager.name, relKey: `coach:${team.id}` } : null;
      else {
        const staff = ctx.services.get("staff");
        const m = staff && typeof staff.members === "function" ? safe("staff", () => staff.members(state, "assistant_coach")[0], null) : null;
        if (m) coach = { name: m.name, relKey: `staff:${m.id}` };
      }
      if (coach) out.push({ id: "coach", kind: "coach", name: coach.name, sub: team.name, cap: T.hostCap("coach", { budget: team.budget, scale }), reach: 0, rel: rel(coach.relKey), relKey: coach.relKey });
    }
    // brands: known ones first (the game's sponsors, brands that like the user), then the season's
    const rels = safe("relations", () => ctx.career.relations({ to: me }) || [], []);
    const liked = rels
      .filter((r) => /^sponsor:/.test(r.from) && r.score >= 3)
      .map((r) => T.SPONSOR_NAMES.find((n) => `sponsor:${slug(n)}` === r.from))
      .filter(Boolean)
      .map((name) => ({ name }));
    const brands = T.brandPicks(ctx.career.rand(`tour:brands:${state.season}:${state.userTeamId}:${state.userPlayerId}`), gameSponsors(state, team).concat(liked));
    for (const b of brands) {
      const key = `sponsor:${slug(b.name)}`;
      out.push({ id: key, kind: "sponsor", name: b.name, short: b.name.split(" ")[0], size: b.size, known: !!b.known, cap: T.hostCap("sponsor", { size: b.size, scale }), reach: T.BRAND_SIZE[b.size].reach, rel: rel(key), relKey: key });
    }
    // friendly orgs: clubs that think well of the user; else the biggest clubs of his region (a cold ask)
    const orgIds = rels
      .filter((r) => /^club:\d+$/.test(r.from) && Number(r.from.slice(5)) !== state.userTeamId && r.score >= 5)
      .sort((a, b) => b.score - a.score)
      .map((r) => Number(r.from.slice(5)));
    const region = (team && team.region) || hostOf(state).region;
    const cold = (state.teams || [])
      .filter((x) => x && !x.national && !x.duelSide && x.id !== state.userTeamId && (!region || x.region === region))
      .sort((a, b) => (Number(b.followers) || 0) - (Number(a.followers) || 0))
      .map((x) => x.id);
    const pickOrgs = orgIds.slice(0, 3);
    for (const id of cold) if (pickOrgs.length < 2 && !pickOrgs.includes(id)) pickOrgs.push(id);
    for (const id of pickOrgs) {
      const x = teamOf(state, id);
      if (!x || x.national) continue;
      out.push({ id: `org:${id}`, kind: "org", name: x.name, short: x.abbrev || x.name, cap: T.hostCap("org", { budget: x.budget, scale }), reach: Math.max(0, Number(x.followers) || 0), rel: rel(`club:${id}`), relKey: `club:${id}`, teamId: id });
    }
    // creators of the scene (the core's roster, ctx.career.creators): the ones who like the user most, else the
    // biggest of his region who mainly play Rocket League (a cold ask)
    for (const c of hostCreators(state, rels, region)) {
      out.push({ id: c.key, kind: "creator", name: c.name, cap: T.hostCap("creator", { followers: c.followers, scale }), reach: c.followers, rel: rel(c.key), relKey: c.key });
    }
    return out;
  }

  /** two creators who could host: friends of the user first (relation 5 or more), then the region's biggest RL creators */
  function hostCreators(state, rels, region) {
    const roster = safe("creators", () => ctx.career.creators || null, null);
    if (!roster || !roster.size) return [];
    const picked = [];
    const friends = rels.filter((r) => roster.isKey(r.from) && r.score >= 5).sort((a, b) => b.score - a.score);
    for (const r of friends) {
      const c = roster.get(r.from);
      if (c && picked.length < 2 && !picked.includes(c)) picked.push(c);
    }
    const cold = roster.list({ focus: "rl", ...(region ? { region } : {}) });
    for (const c of cold.length ? cold : roster.list({ focus: "rl" })) if (picked.length < 2 && !picked.includes(c)) picked.push(c);
    return picked;
  }

  /** the user for the host model: his name (followers, the club's rank, his level), the setting, the season */
  function whoOf(state) {
    const team = userTeam(state);
    const p = userPlayer(state);
    const cands = T.candidates(state, 3);
    const own = team ? cands.find((c) => c.id === team.id) : null;
    const rankPct = own && cands.length > 1 ? 1 - (own.rank - 1) / (cands.length - 1) : null;
    const tf = team ? Math.max(0, Number(team.followers) || 0) : 0;
    const followers = p ? Math.max(0, Number(p.followers) || 0) + 0.3 * tf : tf;
    const skill = p ? clampN(((Number(p.rating) || 0) - 55) / 35, 0, 1) : null;
    // where in the season: from its first event to its end
    const cal = T.seasonCalendar(state, []).filter((e) => e.source === "game");
    let phase = null;
    if (cal.length) {
      const first = cal.reduce((a, e) => (e.startDate < a ? e.startDate : a), cal[0].startDate);
      const span = dayNo(T.seasonEnd(state, cal)) - dayNo(first);
      if (span > 0) phase = clampN((dayNo(state.currentDate) - dayNo(first)) / span, 0, 1);
    }
    const diff = ctx.settings.get("hostDifficulty", state);
    return { rep: { followers, rankPct, skill }, difficulty: ["easy", "normal", "hard"].includes(diff) ? diff : "normal", phase, hasTeam: !!team, season: state.season, userKey: userKeyOf(state) };
  }

  /** texts of the host model in the game's language (reasons, counter-offers) */
  const sayFx = { say: (x, v) => say(x, v), money: (n) => money(n), date: (d) => date(d) };

  // posts on Y: the y-posts service (y-social) writes as a player; else a plain post (a player, or the media)
  const MEDIA = { name: "RL Insider", handle: "rlinsider", followers: 184000 };
  const handle = (name) => String(name || "player").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 15) || "player";
  function post(state, o) {
    const textOf = (l) => say(o.text, o.vars);
    const both = { textEn: T.fill(o.text.en, o.vars), textDe: T.fill(o.text.de, o.vars) };
    if (o.media) return ctx.career.post({ kind: "fan", authorId: -1, viewer: true, name: MEDIA.name, handle: MEDIA.handle, club: "", followers: MEDIA.followers, verified: true, text: textOf() }, state);
    const team = teamOf(state, o.teamId);
    if (!team || o.teamId >= NATION_BASE) return null;
    const ps = (team.playerIds || []).map((id) => playerOf(state, id)).filter((p) => p && !p.retired && p.id !== state.userPlayerId);
    ps.sort((a, b) => (Number(b.followers) || 0) - (Number(a.followers) || 0));
    const author = (o.authorId != null && playerOf(state, o.authorId)) || ps[0];
    if (!author) return null;
    const svc = ctx.services.get("y-posts");
    if (svc && typeof svc.post === "function") {
      const id = safe("y-posts", () => svc.post({ author: author.id, kind: "tournament", vars: Object.assign({ text: textOf() }, both), mention: false }), null);
      if (id != null && id !== false) return id;
    }
    return ctx.career.post({ kind: "player", authorId: author.id, name: author.name, handle: handle(author.name), club: team.name, followers: author.followers || 0, verified: (author.followers || 0) >= 50000, text: textOf() }, state);
  }

  // ------------------------------------------------------------------ the matches

  const markOf = (f) => (f && f.rlcEvent && typeof f.rlcEvent === "object" && f.rlcEvent.owner === "tournaments" ? f.rlcEvent : null);
  const arenaOf = (cfg) => (!cfg.lan ? "open" : cfg.venue === "stadium" ? "worlds" : cfg.venue === "arena" ? "paris" : "open");

  function groupOf(t, s) {
    const st = (t.event.stages || []).find((x) => x.key === s.stageKey);
    const g = st && (st.groupsList || []).find((x) => x.letter && s.id.indexOf(x.prefix + "-") === 0);
    return g ? g.letter : null;
  }

  /** a series of our own model (national teams; 1v1/2v2 that cannot be played) */
  function simulate(state, t, s) {
    const lineup = (id) => (t.lineups && t.lineups[id] && t.lineups[id].length ? t.lineups[id] : infoFor(state, t).lineup(id));
    const a = lineup(s.teamA);
    const b = lineup(s.teamB);
    const rand = ctx.career.rand(`tour:${t.id}:sim:${s.id}`);
    let rates = null;
    const sm = G("simModel");
    const cars = fn("simCars");
    if (sm && typeof sm.rates === "function" && cars) {
      rates = safe("simModel", () => {
        const r = sm.rates(cars(state, a, null), cars(state, b, null));
        return r && isFinite(r.home) && isFinite(r.away) ? { home: r.home, away: r.away, share: isFinite(r.share) ? r.share : 0.5 } : null;
      }, null);
    }
    if (!rates) {
      const mr = fn("matchRating");
      const level = (ids) => {
        const ps = ids.map((id) => playerOf(state, id)).filter(Boolean);
        if (!ps.length) return 60;
        return ps.reduce((x, p) => x + (mr ? Number(safe("matchRating", () => mr(p), p.rating)) || p.rating : Number(p.rating) || 60), 0) / ps.length;
      };
      rates = T.fallbackRates(level(a), level(b));
    }
    const pois = fn("poisson");
    const r = T.simSeries(rates, s.bestOf, rand, pois ? (l, rr) => pois(l, rr) : null);
    return { winner: r.winner === 0 ? s.teamA : s.teamB, score: r.score, goals: r.goals, games: r.games };
  }

  /** does a tournament play its matches with our model (no fixtures)? */
  function internal(state, t) {
    if (t.cfg.nations) return true;
    if (t.mixed && !smallHooks) return true;
    if (t.cfg.teamSize < 3) return !smallHooks || ctx.settings.get("smallMatches", state) === "sim";
    return false;
  }

  function env(state, data) {
    const fx = effects(state, data);
    const infos = new Map();
    return {
      fx,
      scale: moneyScale(state),
      sponsorMails: ctx.settings.get("sponsorMails", state) !== false,
      rand: (key) => ctx.career.rand(key),
      info: (t) => {
        if (!infos.has(t.id)) infos.set(t.id, infoFor(state, t));
        return infos.get(t.id);
      },
      internal: (t) => internal(state, t),
      hostEnv: () => (hostsOn(state) ? { hosts: hostList(state), who: whoOf(state), plan: (cfg) => planCtx(state, data, cfg) } : null),
      simulate: (t, s) => simulate(state, t, s),
      mark: (t, s) => ({
        rlcEvent: {
          owner: "tournaments",
          event: t.id,
          name: t.name,
          stage: s.stage,
          group: groupOf(t, s),
          arena: arenaOf(t.cfg),
          teamSize: t.cfg.teamSize,
          mixed: t.mixed ? t.mixed.kind : undefined,
          sides: t.mixed ? { [s.teamA]: (MIX.teamOf(t, s.teamA) || {}).name || "", [s.teamB]: (MIX.teamOf(t, s.teamB) || {}).name || "" } : undefined,
          lineups: t.cfg.teamSize < 3 || t.mixed ? { [s.teamA]: (t.lineups || {})[s.teamA] || [], [s.teamB]: (t.lineups || {})[s.teamB] || [] } : null,
        },
      }),
    };
  }

  let busy = false;
  function run(state) {
    if (busy || !on(state) || !state.currentDate) return;
    busy = true;
    try {
      const data = store.get(state);
      if (!data.list.some((t) => t.status === "announced" || t.status === "running")) return;
      const done = T.progress(state, data, env(state, data));
      for (const t of done) ctx.log.info(`${t.name}: won by ${t.result && t.result.champion}`);
    } catch (e) {
      ctx.log.error("tournament day failed:", e);
    } finally {
      busy = false;
    }
  }

  function day(state) {
    if (!on(state) || !state.currentDate) return;
    try {
      const data = store.get(state);
      const e = env(state, data);
      T.daily(state, data, e);
      safe("circuit", () => circuitDay(state, data, e), null);
      if (ctx.settings.get("aiHosts", state) === true && userTeam(state)) {
        T.maybeAiEvent(state, data, { cands: T.candidates(state, 3), rand: ctx.career.rand(`tour:ai:${state.currentDate}`), scale: e.scale, calendar: T.seasonCalendar(state, othersAndCircuit(state)) }, e);
      }
    } catch (err) {
      ctx.log.error("tournament daily failed:", err);
    }
  }

  // ------------------------------------------------------------------ the season circuit (circuit.js)

  /** the career's circuit mode: "realistic", "advanced" or null (off) */
  function circuitMode(state) {
    const m = ctx.settings.get("circuit", state);
    if (m === "off") return null;
    return C.MODES.includes(m) ? m : "realistic";
  }
  /** our tournaments and the circuit's planned events, for the calendars (the free weeks go separately) */
  function calendarAll(state, data) {
    const own = T.calendar(state, data);
    const c = data.circuit;
    if (!c || !c.plan || c.season !== state.season || !circuitMode(state)) return own;
    return own.concat(C.calendarOf(c.plan, c.made).filter((e) => !e.free));
  }
  /** the other plugins' events and the circuit's (planned and made), for the user's own plans and the other orgs' cups */
  function othersAndCircuit(state) {
    const data = store.get(state);
    const c = data.circuit;
    const out = pluginEvents(state);
    if (c && c.plan && c.season === state.season && circuitMode(state)) for (const e of C.calendarOf(c.plan, c.made)) if (!e.free) out.push({ id: e.id, kind: "circuit", name: e.name, startDate: e.startDate, endDate: e.endDate, big: e.tier !== "region", source: "plugin" });
    for (const t of data.list) if (t.circuit && (t.status === "announced" || t.status === "running")) out.push({ id: t.id, kind: "circuit", name: t.name, startDate: t.startDate, endDate: t.endDate, big: t.circuit.tier !== "region", source: "plugin" });
    return out;
  }
  const seedOf = (state) => Math.floor(ctx.career.rand(`circuit:seed:${state.userTeamId}`)() * 4294967296);

  /**
   * The season's plan, made once per season (and again when the mode changes; events made already stay).
   * Needs the game's events of the season: the plan goes around them.
   */
  function ensureCircuit(state, data) {
    const mode = circuitMode(state);
    if (!mode || !userTeam(state)) return null;
    const c = data.circuit;
    if (c && c.season === state.season && c.mode === mode && c.version === C.PLAN_VERSION) return c;
    // a running season planned by an older version: new events from today on, and a mail that says so
    const upgraded = !!(c && c.season === state.season && c.version !== C.PLAN_VERSION);
    const cal = T.seasonCalendar(state, pluginEvents(state));
    const game = cal.filter((e) => e.source === "game");
    if (!game.length) return null;
    const last = game.reduce((m, e) => (e.endDate > m ? e.endDate : m), game[0].endDate);
    if (last < state.currentDate) return null; // the season is over, the next one is not drawn yet
    const sameSeason = !!(c && c.season === state.season);
    const busy = cal.concat(data.list.filter((t) => t.status === "announced" || t.status === "running").map((t) => ({ startDate: t.startDate, endDate: t.endDate })));
    // the creator cups' hosts: the scene's creators of this career (the shared roster), the best known first
    const hosts = (() => {
      try {
        const r = ctx.career && ctx.career.creators;
        const list = r && typeof r.list === "function" ? r.list({}) : [];
        return list.slice().sort((a, b) => (Number(b.followers) || 0) - (Number(a.followers) || 0)).slice(0, 12).map((x) => x.name).filter(Boolean);
      } catch (e) {
        return [];
      }
    })();
    const p = C.plan({ year: Number(last.slice(0, 4)), mode, region: hostOf(state).region, to: last, busy, today: state.currentDate, seed: seedOf(state), last: c && !sameSeason && c.plan ? c.plan.series : null, nights: sameSeason ? Object.keys(c.made || {}).filter((k) => /:midweek-\d+$/.test(k)).length : 0, hosts });
    data.circuit = {
      version: C.PLAN_VERSION,
      season: state.season,
      year: p.year,
      mode,
      plan: p,
      made: sameSeason ? c.made || {} : {},
      results: sameSeason ? c.results || {} : {},
      partners: sameSeason && c.partners ? c.partners : C.partners(T.candidates(state, 3)),
      points: sameSeason ? c.points || {} : {},
      nights: sameSeason ? c.nights || 0 : 0,
      nightMailed: sameSeason ? !!c.nightMailed : false,
      mailed: sameSeason && !upgraded ? !!c.mailed : false,
      upgraded,
    };
    ctx.log.info(`season circuit ${p.year} (${mode}): ${p.events.length} events, ${p.free.length} free weeks`);
    return data.circuit;
  }

  /** the season mail: what the season holds, in one place */
  function seasonMail(state, c) {
    const fxs = effects(state, store.get(state));
    const p = c.plan;
    const list = p.events.map((ev) => `· ${date(ev.startDate)}: ${ev.name}${ev.lan ? ` (${C.whereOf(say, ev)})` : ""}`).join("\n");
    const weeks = (p.free || []).map((f) => `${date(f.startDate)} – ${date(f.endDate)}`).join(", ");
    const vars = { year: p.year, n: p.events.length, list, rlcs: say(p.year >= 2027 ? C.TEXT.rlcs2027 : C.TEXT.rlcs2026), free: weeks ? say(C.TEXT.seasonFree, { weeks }) : "" };
    let body = say(C.TEXT.seasonBody, vars);
    const debut = p.debut && (C.SERIES[p.debut] || C.SPECIALS[p.debut]);
    if (debut) body += "\n" + say(C.TEXT.debut, { name: debut.name });
    fxs.mail(c.upgraded ? say(C.TEXT.seasonNew) : say(C.TEXT.seasonTitle, vars), body);
  }

  /** does the user's club have something in a period: a match, its own tournament, an event it said yes to */
  function userBusy(state, data, from, to) {
    const own = state.userTeamId;
    if ((state.fixtures || []).some((f) => f && !f.played && (f.homeId === own || f.awayId === own) && f.date >= from && f.date <= to)) return true;
    return data.list.some((t) => (t.status === "announced" || t.status === "running") && T.overlaps(from, to, t.startDate, t.endDate) && (!t.ai ? t.cfg.includeOwn !== false : t.invites.some((r) => r.teamId === own && r.status === "accepted")));
  }

  /** one day: the planned events whose time has come become tournaments */
  function circuitDay(state, data, e) {
    const c = ensureCircuit(state, data);
    if (!c) return;
    if (!c.mailed) {
      c.mailed = true;
      safe("season mail", () => seasonMail(state, c), null);
    }
    const today = state.currentDate;
    const region = hostOf(state).region;
    for (const ev of c.plan.events) {
      if (c.made[ev.key] || ev.skipped || today < ev.announceOn) continue;
      if (today > addDays(ev.startDate, -3)) {
        ev.skipped = true;
        continue;
      }
      // a stage that needs the places of the one before waits for it (at the latest until 4 days before)
      const waiting = (ev.needs || []).some((s) => {
        const before = c.plan.events.find((x) => x.series === s);
        if (!before || before.skipped || c.made[before.key] === "none") return false;
        return !c.results[s];
      });
      if (waiting && today < addDays(ev.startDate, -4)) continue;
      const t = C.instantiate(state, data, ev, {
        cands: T.candidates(state, ev.teamSize),
        region,
        results: c.results,
        partners: c.partners,
        points: c.points || {},
        rand: ctx.career.rand(`circuit:${ev.key}:${state.userTeamId}`),
        regionName: (r) => (((state.regions || []).find((x) => x && x.id === r) || {}).name) || C.REGION_NAME[r] || null,
        nationName: (n) => (((state.intl && state.intl.nations) || []).find((x) => x && (x.nation === n || x.name === n)) || {}).name || null,
        scale: e.scale,
        busyUser: (from, to) => userBusy(state, data, from, to),
      });
      c.made[ev.key] = t ? t.id : "none";
      if (t) circuitMails(state, t, ev, e);
    }
  }

  function circuitMails(state, t, ev, e) {
    const fx = e.fx;
    const row = t.invites.find((r) => r.teamId === state.userTeamId);
    const vars = { name: t.name, teams: t.invites.length, prize: money(t.cfg.prize), format: fx.format(t.cfg), where: C.whereOf(say, t), date: date(t.startDate), until: date(addDays(t.startDate, -2)) };
    if (row && t.mixed) {
      mixedMail(state, t, fx, vars);
      fx.note({ kind: "invite", tournament: t.id, name: t.name, host: t.host.name });
    } else if (row && ev.points) {
      // the nights of the Midweek Series: the first of a season says how it works, the others are a short notice
      const c = data0(state);
      if (c && !c.nightMailed) {
        c.nightMailed = true;
        fx.mail(say(C.TEXT.openTitle, vars), say(C.TEXT.nightBody, Object.assign({ mode: `${t.cfg.teamSize}v${t.cfg.teamSize}` }, vars)));
      }
      fx.note({ kind: "invite", tournament: t.id, name: t.name, host: `${t.cfg.teamSize}v${t.cfg.teamSize} · ${date(t.startDate)}` });
    } else if (row && row.status === "accepted") fx.mail(say(C.TEXT.qualifiedTitle, vars), say(C.TEXT.qualifiedBody, vars));
    else if (row) {
      const stake = ev.series === "club-open" ? say(ev.note === "kickoff+league" ? C.TEXT.stakeClubOpen : C.TEXT.stakeLeague) : "";
      if (ev.entry === "open") fx.mail(say(C.TEXT.openTitle, vars), say(C.TEXT.openBody, Object.assign({ stake }, vars)));
      else fx.mail(say(C.TEXT.inviteTitle, vars), say(C.TEXT.inviteBody, vars));
      fx.note({ kind: "invite", tournament: t.id, name: t.name, host: t.host.name });
    }
    if (ev.tier === "rlcs" || ev.tier === "intl" || (ev.tier === "special" && t.cfg.lan)) fx.news({ headline: say(C.TEXT.newsAnnounceHead, vars), body: say(C.TEXT.newsAnnounceBody, Object.assign({}, vars, { where: C.whereOf(say, t) })) });
  }

  const data0 = (state) => store.get(state).circuit || null;
  /** the user (or a player of his club) is in an event with drafted rosters: as captain, as a pick, or called up */
  function mixedMail(state, t, fx, vars) {
    const m = t.mixed;
    if (!m.me) return;
    const nm = (id) => (playerOf(state, id) || { name: "?" }).name;
    const team = m.teams[m.me.team] || { players: [] };
    const v = Object.assign({ player: nm(m.me.id), captain: nm(team.captain), team: team.name, players: team.players.map(nm).join(", ") }, vars, { teams: m.teams.length });
    if (m.me.captain && m.size === 2) return fx.mail(say(C.TEXT.duoTitle, v), say(C.TEXT.duoBody, v));
    if (m.me.captain) return fx.mail(say(isManager(state) ? C.TEXT.captainTitleM : C.TEXT.captainTitle, v), say(C.TEXT.captainBody, v));
    if (!m.draft) return fx.mail(say(C.TEXT.calledTitle, v), say(C.TEXT.calledBody, v));
    const i = m.draft.picks.findIndex((x) => x.id === m.me.id);
    return fx.mail(say(C.TEXT.draftedTitle, v), say(C.TEXT.draftedBody, Object.assign(v, { round: i < 0 ? 1 : m.draft.picks[i].round + 1, pick: i + 1 })));
  }

  /** the creation switch of the new-career screen (ui.js): the mode the next new career gets */
  let pickedMode = null;
  ctx.actions.register("circuit-pick", (p) => {
    pickedMode = p && C.MODES.includes(p.mode) ? p.mode : null;
    return { ok: true, mode: pickedMode };
  });
  if (ctx.hooks.has("engine:generateLeague")) {
    ctx.hooks.after(
      "engine:generateLeague",
      (state) => {
        const mode = pickedMode;
        pickedMode = null;
        if (!mode || !state || !Array.isArray(state.teams)) return state;
        safe("circuit mode", () => ctx.settings.set("circuit", mode, state), null);
        return state;
      },
      { anyCareer: true }
    );
  }
  ctx.events.on("game:career-loaded", ({ state }) => {
    if (!on(state)) return;
    // the calendar is full from the first day: the plan is made as soon as the career is open
    safe("circuit", () => ensureCircuit(state, store.get(state)), null);
  });

  // ------------------------------------------------------------------ hooks into the game

  if (ctx.hooks.has("league:progressEvents")) ctx.hooks.after("league:progressEvents", (_r, args) => run(args[0]));
  else ctx.log.error("game function progressEvents not found: tournaments cannot run");
  ctx.events.on("game:day-advanced", ({ state }) => day(state));

  // 1v1 and 2v2: the fixture says its size, our line-ups play, no short-handed penalty; drafted rosters (any size):
  // the players of the draft play, not the club that carries them
  if (smallHooks) {
    const small = (f) => {
      const m = markOf(f);
      return m && (m.teamSize === 1 || m.teamSize === 2 || m.mixed) ? m : null;
    };
    const lineupNow = (state, team, m) => {
      if (m.mixed) return ((m.lineups || {})[team && team.id] || []).filter((id) => playerOf(state, id));
      const tour = (store.get(state).list || []).find((x) => x.id === m.event);
      if (!tour || !team) return ((m.lineups || {})[team && team.id] || []).slice();
      const ids = team.id === state.userTeamId ? ownLineup(state, tour, team) : T.lineupOf(state, team, m.teamSize);
      return ids.length ? ids : ((m.lineups || {})[team.id] || []).slice();
    };
    ctx.hooks.around("league:teamSizeOf", (next, f, ...rest) => {
      const m = small(f);
      return m ? m.teamSize : next(f, ...rest);
    });
    ctx.hooks.around("league:lineupFor", (next, state, team, f, ...rest) => {
      const m = small(f);
      if (!m || !team) return next(state, team, f, ...rest);
      return safe("lineupFor", () => lineupNow(state, team, m), null) || next(state, team, f, ...rest);
    });
    ctx.hooks.around("league:sideLineup", (next, state, f, ...rest) => {
      const m = small(f);
      if (!m) return next(state, f, ...rest);
      const team = f.homeId === state.userTeamId || f.awayId === state.userTeamId ? teamOf(state, state.userTeamId) : null;
      return team ? safe("sideLineup", () => lineupNow(state, team, m), null) || next(state, f, ...rest) : next(state, f, ...rest);
    });
    ctx.hooks.around("league:teamStrength", (next, state, ids, f, ...rest) => {
      const r = next(state, ids, f, ...rest);
      const m = small(f);
      if (!m || !Array.isArray(ids) || !ids.length || ids.length > m.teamSize || typeof r !== "number") return r;
      const table = G("SHORT_HANDED") || { 3: 0, 2: 15, 1: 32, 0: 45 };
      return r + (Number(table[Math.min(3, ids.length)]) || 0);
    });
  }

  // The game's morale after a series counts everybody of the club who did not play as benched (mafe: after three 2v2
  // matches the third player was unhappy and the board wrote that he only watched). In a 1v1, a 2v2 or with drafted
  // rosters there is no place for him: only the players who were entered feel the result, nobody's bench run grows.
  const MORALE_IN = ["league:finishSimulatedSeries", "league:seriesAfterGame", "league:forfeitUserSeries"];
  if (ctx.hooks.has("league:applyMatchMorale") && MORALE_IN.every((id) => ctx.hooks.has(id))) {
    let ending = null;
    for (const id of MORALE_IN)
      ctx.hooks.around(id, (next, state, f, ...rest) => {
        const before = ending;
        const m = markOf(f);
        ending = m && (m.teamSize === 1 || m.teamSize === 2 || m.mixed) ? m : null;
        try {
          return next(state, f, ...rest);
        } finally {
          ending = before;
        }
      });
    ctx.hooks.around("league:applyMatchMorale", (next, state, team, ids, ...rest) => {
      if (!ending || !team || !Array.isArray(ids)) return next(state, team, ids, ...rest);
      return next(state, Object.assign({}, team, { playerIds: (team.playerIds || []).filter((id) => ids.includes(id)) }), ids, ...rest);
    });
  } else ctx.log.warn("1v1/2v2: the game's morale after a match was not found, whoever is not entered counts as benched");

  // replays and arenas: the tournament's name and a stage that fits the venue
  if (ctx.hooks.has("main:replayCompetition")) {
    ctx.hooks.after("main:replayCompetition", (name, args) => {
      const m = markOf(args[0]);
      return m && m.name ? m.name : name;
    });
  }
  if (ctx.hooks.has("main:arenaPoolFor")) {
    ctx.hooks.after("main:arenaPoolFor", (pool, args) => {
      const m = markOf(args[0]);
      return m && m.arena ? m.arena : pool;
    });
  }

  // ------------------------------------------------------------------ the window

  function compactView(state) {
    const data = store.get(state);
    const e = env(state, data);
    const v = T.view(state, data, e);
    v.calendar = calendarAll(state, data);
    const c = data.circuit;
    v.circuit = c && c.plan && c.season === state.season && circuitMode(state) ? { year: c.year, mode: c.mode, free: c.plan.free || [], debut: c.plan.debut || null, waiting: v.list.filter((x) => x.userInvite === "pending" || x.turn).length } : null;
    v.career = isManager(state) ? "manager" : "player";
    v.funds = funds(state);
    v.host = hostOf(state).name;
    v.smallSim = !smallHooks;
    v.hostRequests = hostsOn(state);
    v.asks = (v.asks || []).map((a) => Object.assign(a, { changesText: a.changes ? T.changesText(sayFx, a.changes) : "", why: T.reasonsText(sayFx, a.reasons, 2), errorText: a.error ? checkText(a.error, { host: a.host }) : "" }));
    return v;
  }

  ctx.events.on("game:snapshot", ({ state, core }) => {
    if (!core || !core.plugins || !state || !Array.isArray(state.teams)) return;
    core.plugins[ctx.id] = on(state) ? safe("view", () => compactView(state), { off: false, list: [], archive: [] }) : { off: true };
  });

  const ERR = (error, extra) => Object.assign({ ok: false, error }, extra || {});
  const need = () => {
    const state = ctx.game.state();
    return on(state) ? state : null;
  };

  /** the context of a plan (the wizard's preview and the announcement) */
  function planCtx(state, data, cfg) {
    const h = hostOf(state);
    const own = data.list.filter((t) => !t.ai && (t.status === "announced" || t.status === "running")).map((t) => ({ name: t.name, startDate: t.startDate, endDate: t.endDate }));
    return {
      state,
      cands: T.candidates(state, (cfg && cfg.teamSize) || 3),
      nations: T.nationCandidates(state, 3),
      today: state.currentDate,
      calendar: T.seasonCalendar(state, othersAndCircuit(state)),
      scale: moneyScale(state),
      easy: ctx.settings.get("money", state) === "easy",
      hostFollowers: h.followers,
      hostRegion: h.region,
      hostName: h.name,
      ownId: h.teamId,
      playerId: h.playerId,
      career: h.career,
      ownTours: own,
      rand: ctx.career.rand(`tour:plan:${state.currentDate}`),
    };
  }

  function checkText(key, vars) {
    return say(T.TEXT.check[key] || { de: key, en: key }, vars);
  }

  /** the wizard's data: presets, the clubs, the calendar, the money */
  ctx.actions.register("setup", () => {
    const state = need();
    if (!state) return null;
    const data = store.get(state);
    const scale = moneyScale(state);
    const h = hostOf(state);
    const nations = T.nationCandidates(state, 3);
    const cal = T.seasonCalendar(state, othersAndCircuit(state));
    const ownTeam = userTeam(state);
    const presets = {};
    for (const k of T.PRESET_KEYS) presets[k] = { name: T.PRESETS[k].name, about: T.PRESETS[k].about, prestige: T.PRESETS[k].prestige, rlcs: RLCS_OF[k] && rlcsPot(state, RLCS_OF[k]) > 0 ? RLCS_OF[k] : null, cfg: presetFor(state, k, scale), off: k === "worldcup" && !(nations && nations.length >= 8) };
    return {
      today: state.currentDate,
      season: state.season,
      career: h.career,
      host: h.name,
      hostTeamId: h.teamId,
      funds: funds(state),
      scale,
      easy: ctx.settings.get("money", state) === "easy",
      smallSim: !smallHooks || ctx.settings.get("smallMatches", state) === "sim",
      presets,
      presetKeys: T.PRESET_KEYS,
      sizes: T.SIZES,
      minLead: T.MIN_LEAD,
      seasonEnd: T.seasonEnd(state, cal),
      calendar: cal.map((e) => ({ id: e.id, kind: e.kind, name: e.name, startDate: e.startDate, endDate: e.endDate, big: !!e.big })),
      own: data.list.filter((t) => !t.ai && (t.status === "announced" || t.status === "running")).map((t) => ({ id: t.id, name: t.name, startDate: t.startDate, endDate: t.endDate })),
      fixtures: ownTeam ? (state.fixtures || []).filter((f) => f && !f.played && (f.homeId === ownTeam.id || f.awayId === ownTeam.id) && !markOf(f)).map((f) => f.date) : [],
      clubs: T.candidates(state, 1).map((c) => ({ id: c.id, name: c.name, abbrev: c.abbrev, region: c.region, rank: c.rank, points: c.points, level: c.level, followers: c.followers, own: c.own })),
      nations: (nations || []).map((c) => ({ id: c.id, name: c.name, abbrev: c.abbrev, region: c.region, level: c.level })),
      regions: (state.regions || []).map((r) => ({ id: r.id, name: r.name, short: r.short || r.id })),
      roster: ownTeam ? (ownTeam.playerIds || []).map((id) => playerOf(state, id)).filter((p) => p && !p.retired).map((p) => ({ id: p.id, name: p.name, rating: Math.round(Number(p.rating) || 0), user: p.id === state.userPlayerId })) : [],
      templates: templates().list,
      names: { de: T.defaultName({ preset: "custom" }, h.name, state.season) },
      organized: { used: T.organizedIn(data, state.season), max: T.ORGANIZED_PER_SEASON },
    };
  });

  /** the wizard's live preview: stages, days, clashes, field, budget, checks */
  ctx.actions.register("preview", (p) => {
    const state = need();
    if (!state) return null;
    const data = store.get(state);
    const pctx = planCtx(state, data, p && p.cfg);
    const pv = T.preview((p && p.cfg) || {}, pctx);
    const byId = new Map((pv.cfg.nations ? pctx.nations || [] : pctx.cands).map((c) => [c.id, c]));
    const eco = pv.eco;
    return {
      cfg: pv.cfg,
      errors: pv.errors.map((k) => ({ key: k, text: checkText(k, Object.assign({}, pv.vars, { min: money(pv.vars.min || 0), date: pv.vars.date ? date(pv.vars.date) : "" })) })),
      warnings: pv.warnings.map((k) => ({ key: k, text: checkText(k, {}) })),
      stages: pv.stages.map((s) => ({ key: s.key, type: s.type, days: s.days, autoDays: s.autoDays, waves: s.waves, expect: s.expect, groups: s.groups, advance: s.advance, wins: s.wins, losses: s.losses })),
      days: pv.days,
      startDate: pv.startDate,
      endDate: pv.endDate,
      lead: pv.lead,
      clash: pv.clash,
      field: pv.invites.list.map((id) => {
        const c = byId.get(id) || {};
        return { id, name: c.name, abbrev: c.abbrev, region: c.region, rank: c.rank, level: c.level, own: id === pctx.ownId };
      }),
      reserve: pv.invites.reserve.length,
      eco: { costs: eco.costs, income: eco.income, cost: eco.cost, incomeLow: eco.incomeLow, incomeExp: eco.incomeExp, incomeHigh: eco.incomeHigh, netLow: eco.netLow, netExp: eco.netExp, netHigh: eco.netHigh, deposit: eco.deposit, rest: eco.rest, minPrize: eco.minPrize, viewers: eco.viewers, attendance: eco.attendance },
      prizes: pv.prizes,
      funds: funds(state),
      internal: internal(state, { cfg: pv.cfg }),
      name: pv.cfg.name || T.defaultName(pv.cfg, pctx.hostName, state.season),
      hosts: hostsOn(state) ? safe("hosts", () => hostOffersFor(state, data, pv, pctx), []) : null,
      hostLead: pv.lead != null && pv.lead < T.HOST_K.lead ? checkText("hostLead", { lead: T.HOST_K.lead }) : null,
      asksOpen: (data.asks || []).filter((a) => a.status === "pending" || a.status === "counter").length,
      asksMax: T.HOST_K.maxOpen,
      organized: { used: T.organizedIn(data, state.season), max: T.ORGANIZED_PER_SEASON },
    };
  });

  /** the hosts for the wizard: a rough chance each (a band), what a counter-offer would be, the reasons as text */
  function hostOffersFor(state, data, pv, pctx) {
    const hctx = T.hostCtx(pv, whoOf(state), data, state.currentDate, pctx);
    return T.hostOffers(hostList(state), pv.cfg, hctx).map((o) =>
      Object.assign(o, {
        kindText: say(T.TEXT.host.kind[o.kind] || { de: o.kind, en: o.kind }),
        bandText: say(T.TEXT.host.band[o.band]),
        counterBandText: o.counterBand != null ? say(T.TEXT.host.band[o.counterBand]) : null,
        counterText: o.counter ? T.changesText(sayFx, o.counter) : null,
        reasons: o.reasons.map((r) => ({ good: r.good, text: say(T.TEXT.host.reason[r.key] || { de: r.key, en: r.key }, r.vars || {}) })),
        blockedText: o.blocked === "pending" ? checkText("hostPending", { host: o.name }) : o.blocked === "cooldown" ? checkText("hostCooldown", { host: o.name, until: date(o.until) }) : null,
      })
    );
  }

  ctx.actions.register("random", () => {
    const state = need();
    if (!state) return null;
    const n = T.nationCandidates(state, 3);
    return T.randomConfig(Math.random, { scale: moneyScale(state), money: funds(state), nationsCount: n ? n.length : 0, maxField: T.candidates(state, 3).length });
  });

  ctx.actions.register("announce", (p) => {
    const state = need();
    if (!state) return ERR("off");
    const data = store.get(state);
    const pctx = planCtx(state, data, p && p.cfg);
    // an organizer's event: it pays everything, the user's team plays it
    const r = p && p.organizer != null ? T.announceOrganized(state, data, p.cfg || {}, pctx, env(state, data), p.organizer) : T.announce(state, data, (p && p.cfg) || {}, pctx, env(state, data));
    if (!r.ok) return ERR(r.error, { text: checkText(r.error, Object.assign({}, r.vars || {}, { min: money((r.vars && r.vars.min) || 0) })) });
    ctx.log.info(`${r.tournament.name} announced${r.tournament.funder && r.tournament.funder.kind === "organizer" ? ` (run by ${r.tournament.funder.name})` : ""} (${r.tournament.cfg.size} teams, ${r.tournament.cfg.prize})`);
    return { ok: true, id: r.id };
  }, { saves: true });

  ctx.actions.register("cancel", (p) => {
    const state = need();
    if (!state || !p) return ERR("off");
    const data = store.get(state);
    return T.cancel(state, data, p.id, "user", env(state, data));
  }, { saves: true });

  ctx.actions.register("sponsor", (p) => {
    const state = need();
    if (!state || !p) return ERR("off");
    const data = store.get(state);
    const t = data.list.find((x) => x && x.id === p.id);
    const s = t && t.sponsors.find((x) => x.id === p.sponsor);
    const r = T.answerSponsor(state, data, p.id, p.sponsor, !!p.yes);
    // a brand that signed remembers the user (and may host his next event); a refused one a little too
    if (r.ok && s) safe("relate", () => ctx.career.relate(`sponsor:${slug(s.name)}`, userKeyOf(state), p.yes ? 4 : -1, `tournaments: ${p.yes ? "signed for" : "turned down for"} ${t.name}`), null);
    return r;
  }, { saves: true });

  /** ask a host to take over the planned tournament */
  ctx.actions.register("askHost", (p) => {
    const state = need();
    if (!state || !p) return ERR("off");
    const data = store.get(state);
    const r = T.askHost(state, data, p.cfg || {}, p.host, env(state, data));
    if (!r.ok) return ERR(r.error, { text: checkText(r.error, Object.assign({}, r.vars || {}, { min: money((r.vars && r.vars.min) || 0), until: r.vars && r.vars.until ? date(r.vars.until) : "", date: r.vars && r.vars.date ? date(r.vars.date) : "" })) });
    ctx.log.info(`asked ${r.ask.host} to host ${r.ask.name} (answer on ${r.ask.answerOn})`);
    return { ok: true, id: r.id, answerOn: r.ask.answerOn };
  }, { saves: true });

  /** the user's answer to a host's counter-offer */
  ctx.actions.register("counter", (p) => {
    const state = need();
    if (!state || !p) return ERR("off");
    const data = store.get(state);
    const r = T.answerCounter(state, data, p.id, !!p.yes, env(state, data));
    if (!r.ok) return ERR(r.error, { text: checkText(r.error, Object.assign({}, r.vars || {}, { min: money((r.vars && r.vars.min) || 0), date: r.vars && r.vars.date ? date(r.vars.date) : "" })) });
    return r;
  }, { saves: true });

  ctx.actions.register("withdraw", (p) => {
    const state = need();
    if (!state || !p) return ERR("off");
    return T.withdrawAsk(state, store.get(state), p.id);
  }, { saves: true });

  ctx.actions.register("invite", (p) => {
    const state = need();
    if (!state || !p) return ERR("off");
    const data = store.get(state);
    return T.answerInvite(state, data, p.id, !!p.yes, env(state, data));
  }, { saves: true });

  /** the season calendar page: the whole season in five acts (season.js) */
  ctx.actions.register("season", () => {
    const state = need();
    if (!state || !state.currentDate) return null;
    const data = store.get(state);
    const c = data.circuit && data.circuit.season === state.season && circuitMode(state) ? data.circuit : null;
    return SEASON.build({
      state,
      today: state.currentDate,
      year: c ? c.year : null,
      plan: c ? c.plan : null,
      made: c ? c.made : {},
      points: c ? c.points : {},
      nights: c ? c.nights : 0,
      list: data.list,
      archive: data.archive,
      others: pluginEvents(state),
      scale: moneyScale(state),
      nameOf: (id) => (teamOf(state, id) || { name: "" }).name,
    });
  });

  /** the user's pick in a draft he is a captain in */
  ctx.actions.register("draftPick", (p) => {
    const state = need();
    if (!state || !p) return ERR("off");
    const data = store.get(state);
    const r = T.draftPick(state, data, p.id, Number(p.player), env(state, data));
    return r.ok ? { ok: true, done: r.done, detail: T.detail(state, data, p.id, env(state, data)) } : ERR(r.error);
  }, { saves: true });

  ctx.actions.register("view", () => {
    const state = need();
    return state ? compactView(state) : null;
  });

  ctx.actions.register("detail", (p) => {
    const state = need();
    if (!state || !p) return null;
    const data = store.get(state);
    return T.detail(state, data, p.id, env(state, data));
  });

  // templates: across all careers (the plugin's own JSON file)
  function templates() {
    const d = ctx.data.get();
    if (!Array.isArray(d.list)) d.list = [];
    return d;
  }
  ctx.actions.register("templates", () => templates().list);
  ctx.actions.register("saveTemplate", (p) => {
    if (!p || !p.cfg) return ERR("empty");
    const d = templates();
    const name = String(p.name || "").trim().slice(0, 40) || "Template";
    const cfg = T.normalize(p.cfg).cfg;
    delete cfg.startDate;
    delete cfg.lineup;
    const scale = (() => {
      const s = ctx.game.state();
      return s ? moneyScale(s) : 1;
    })();
    // kept in real dollars, so a template fits careers with another money scale
    cfg.prize = Math.round(cfg.prize / scale);
    cfg.entryFee = Math.round(cfg.entryFee / scale);
    const old = d.list.find((x) => x.name === name);
    if (old) Object.assign(old, { cfg, saved: new Date().toISOString().slice(0, 10) });
    else d.list.push({ id: `tpl${Date.now().toString(36)}`, name, cfg, saved: new Date().toISOString().slice(0, 10) });
    if (d.list.length > 40) d.list.splice(0, d.list.length - 40);
    ctx.data.save();
    return { ok: true, list: d.list };
  });
  ctx.actions.register("loadTemplate", (p) => {
    const d = templates();
    const tpl = d.list.find((x) => p && x.id === p.id);
    if (!tpl) return ERR("missing");
    const state = ctx.game.state();
    const scale = state ? moneyScale(state) : 1;
    const cfg = JSON.parse(JSON.stringify(tpl.cfg));
    cfg.prize = Math.round((cfg.prize || 0) * scale);
    cfg.entryFee = Math.round((cfg.entryFee || 0) * scale);
    return { ok: true, cfg: T.normalize(cfg).cfg };
  });
  ctx.actions.register("deleteTemplate", (p) => {
    const d = templates();
    d.list = d.list.filter((x) => !p || x.id !== p.id);
    ctx.data.save();
    return { ok: true, list: d.list };
  });

  // switched off in a running career: planned tournaments are cancelled, open matches removed
  ctx.settings.onChange(({ key, value }) => {
    if ((key !== "enabled" && key !== "hostRequests") || value !== false) return;
    const state = ctx.game.state();
    if (!state || !Array.isArray(state.teams)) return;
    const data = store.get(state);
    // open requests to hosts are taken back
    for (const a of data.asks || []) if (a.status === "pending" || a.status === "counter") Object.assign(a, { status: "withdrawn", closed: state.currentDate });
    if (key === "hostRequests") return;
    const e = env(state, data);
    for (const t of data.list.slice()) {
      if (t.status === "announced") T.cancel(state, data, t.id, "off", e);
      else if (t.status === "running") {
        t.status = "cancelled";
        t.cancelled = { date: state.currentDate, reason: "off", refund: 0 };
      }
    }
    if (Array.isArray(state.fixtures)) {
      const before = state.fixtures.length;
      state.fixtures = state.fixtures.filter((f) => !(f && !f.played && markOf(f) && state.pendingMatch !== f.id));
      if (state.fixtures.length !== before) ctx.log.info(`tournaments off: ${before - state.fixtures.length} open match(es) removed`);
    }
  });

  // ------------------------------------------------------------------ the played qualifier of an RLCS Open (World plus)

  /**
   * World plus asks for it when the user's club is not among the seeded places of an Open in its region: a knockout
   * of the clubs outside them on two days before the Open, ending `daysBefore` days before it at the latest and
   * moved earlier when the user's club has something else then. q: { key, open, openDate, teams, through, bestOf,
   * daysBefore }. -> { id, startDate, endDate } or null (off, too late, no free days, too few teams).
   */
  function openQualifier(state, q) {
    if (!on(state) || !state.currentDate || !q || !q.key || !q.openDate) return null;
    const data = store.get(state);
    const had = data.list.find((t) => t && t.openQual && t.openQual.key === q.key);
    if (had) return { id: had.id, startDate: had.startDate, endDate: had.endDate };
    const earliest = addDays(state.currentDate, 2); // a mail first, then the matches
    let end = addDays(q.openDate, -(q.daysBefore || 3));
    let start = addDays(end, -1);
    while (start >= earliest && userBusy(state, data, start, end)) {
      end = addDays(end, -1);
      start = addDays(end, -1);
    }
    if (start < earliest) return null;
    const name = say(T.TEXT.qual.name, { open: q.open });
    const t = T.openQualifier(state, data, { key: q.key, open: q.open, openDate: q.openDate, teams: q.teams, through: q.through, bestOf: q.bestOf || 5, startDate: start, endDate: end, name });
    if (!t) return null;
    const fx = effects(state, data);
    if (t.invites.some((r) => r.teamId === state.userTeamId)) {
      fx.mail(
        say(T.TEXT.qual.title, { open: q.open }),
        say(T.TEXT.qual.body, { open: q.open, date: date(q.openDate), direct: Number(q.direct) || 12, slots: q.through, teams: t.invites.length, bo: t.cfg.bo.qualifier, from: date(start), to: date(end) })
      );
    }
    ctx.log.info(`${q.open}: open qualifier ${t.id}, ${t.invites.length} clubs for ${q.through} places, ${start} to ${end}`);
    return { id: t.id, startDate: start, endDate: end };
  }
  /** a qualifier's state: { status: "running" | "done", through } or null (none for this key) */
  function openQualifierResult(state, key) {
    if (!state || !key) return null;
    const data = store.get(state);
    const res = data.openQuals && data.openQuals[key];
    if (res) return { status: "done", through: (res.through || []).slice() };
    const t = data.list.find((x) => x && x.openQual && x.openQual.key === key);
    if (!t) return null;
    return { status: t.status === "cancelled" ? "cancelled" : "running", through: [] };
  }

  /** calls a qualifier off before it begins (the user has no club any more); true when there was one */
  function dropOpenQualifier(state, key) {
    const data = store.get(state);
    const i = data.list.findIndex((t) => t && t.openQual && t.openQual.key === key && t.status === "announced");
    if (i < 0) return false;
    ctx.log.info(`${data.list[i].name}: called off, there is no club to play it for`);
    data.list.splice(i, 1);
    return true;
  }

  /**
   * the clubs' places of a finished tournament. Drafted rosters are no club's result: only the user's own place counts
   * (his team is carried by his club); a clash is won by a camp, its clubs share the first place.
   */
  const finishedPlacings = (s, t) => t.result.placings.filter((p) => !t.mixed || (p.teamId === s.userTeamId && !!t.mixed.me)).map((p) => ({ teamId: p.teamId, place: p.place, prize: p.prize || 0 }));

  // for other plugins: what runs and what the user hosted
  ctx.services.provide("tournaments", {
    /** an RLCS Open's played qualifier (World plus): made once per Open; see openQualifier above */
    openQualifier: (state, q) => safe("open qualifier", () => openQualifier(state, q), null),
    dropOpenQualifier: (state, key) => safe("open qualifier drop", () => dropOpenQualifier(state, key), false),
    openQualifierResult: (state, key) => safe("open qualifier result", () => openQualifierResult(state, key), null),
    /** the editor closes a club: the running cup it plays in (its name) or null; and out of the cups to come */
    clubBusy: (state, teamId) => safe("club busy", () => (store.has(state) ? T.clubBusy(store.get(state), teamId) : null), null),
    clubGone: (state, teamId) => safe("club gone", () => (store.has(state) ? T.clubGone(state, store.get(state), teamId) : null), null),
    /** the career setup (career-setup): a new career's calendar and money ({ circuit, money }); unknown values stay */
    configureNew: (state, o) => {
      const ok = { circuit: ["realistic", "advanced", "off"], money: ["normal", "easy"] };
      for (const k of Object.keys(ok)) if (o && ok[k].includes(o[k])) ctx.settings.set(k, o[k], state);
      return true;
    },
    list: () => {
      const state = ctx.game.state();
      return state && on(state) ? T.view(state, store.get(state), env(state, store.get(state))).list : [];
    },
    /**
     * every finished tournament of the career (running list and archive): { id, name, season, startDate, endDate,
     * tier (circuit tier, "region" for an AI host's, "own"), short, teamSize, placings: [{ teamId, place, prize }] }
     */
    finished: (state) => {
      const s = state || ctx.game.state();
      if (!s || !on(s)) return [];
      const data = store.get(s);
      const out = [];
      const seen = new Set();
      for (const t of [...(data.list || []), ...(data.archive || [])]) {
        // an Open's qualifier is no tournament to win (its clubs through share the first place)
        if (!t || seen.has(t.id) || t.status !== "done" || t.openQual || !t.result || !Array.isArray(t.result.placings)) continue;
        seen.add(t.id);
        out.push({ id: t.id, name: t.name, season: t.season != null ? t.season : s.season, startDate: t.startDate, endDate: t.endDate, tier: t.circuit ? t.circuit.tier : t.ai ? "region" : "own", short: t.circuit ? t.circuit.short || null : null, teamSize: t.cfg ? t.cfg.teamSize : 3, mixed: !!t.mixed, placings: finishedPlacings(s, t) });
      }
      return out;
    },
  });
};
