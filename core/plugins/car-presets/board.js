"use strict";

/**
 * The scoreboard at the top of a match (sent to our BakkesMod plugin as "board").
 *
 * RL Career Hub's matches show Rocket League's own scorebug. With this setting our plugin draws one of three
 * designs over it instead: team names, logos and colours from the career, the series (game 3 of a best of 5,
 * games won) and the competition. "Automatic" picks the design by the competition: the big LAN events get
 * "Esports Pro", opens and cups "Cyber Tournament", everything else "Minimal Broadcast". "Game default" draws
 * nothing and also turns RL Career Hub's own score line (its plugin's cvar rlcareer_scorebug) off, so only Rocket
 * League's scorebug is left; "RL Career's score line" draws nothing and leaves the hub's line on. Score and clock come live from the game; the profile here is sent once before
 * each match. Pure functions, so they are tested without the hub (test/car-presets-board.test.js).
 */

const DESIGNS = ["ivory", "auto", "game", "hub", "pro", "minimal", "cyber"];
const DEFAULT = "ivory";
/** the setting's key (plugin.json) */
const SETTING = "scoreboard";

/** event kinds per design for "automatic" (the hub's events and the plugins' own competitions) */
const BIG = new Set(["major", "worlds", "championship", "international", "lan", "ewc", "world-cup", "worldcup"]);
const CUP = new Set(["open", "cup", "qualifier", "lcq", "regional", "tournament", "tournaments", "hosted"]);

const STAGES = {
  group: { de: "Gruppenphase", en: "Group stage" },
  swiss: { de: "Swiss-Phase", en: "Swiss stage" },
  upper: { de: "Oberes Tableau", en: "Upper bracket" },
  lower: { de: "Unteres Tableau", en: "Lower bracket" },
  playoff: { de: "Playoffs", en: "Playoffs" },
  playoffs: { de: "Playoffs", en: "Playoffs" },
  quarter: { de: "Viertelfinal", en: "Quarterfinal" },
  semi: { de: "Halbfinal", en: "Semifinal" },
  final: { de: "Final", en: "Grand final" },
  league: { de: "Liga", en: "League" },
};

/** a known design, or automatic */
function design(v) {
  return typeof v === "string" && DESIGNS.includes(v) ? v : DEFAULT;
}

/** the design to draw: the setting, with "automatic" decided by the kind of competition; "off" for the game's own */
function choose(setting, eventKind, international) {
  const d = design(setting);
  if (d === "game" || d === "hub") return "off";
  if (d === "ivory") return "minimal";
  if (d !== "auto") return d;
  const k = String(eventKind || "").toLowerCase();
  if (BIG.has(k) || international === true) return "pro";
  if (CUP.has(k)) return "cyber";
  return "minimal";
}

/** "#rrggbb" or "#rgb", else null */
function color(v) {
  return typeof v === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim()) ? v.trim().toLowerCase() : null;
}

/** the file name the plugin finds the logo under (data\rlcareercore\board\): letters, digits, "-", "_", "." */
function logoName(file) {
  if (typeof file !== "string" || !file.trim()) return null;
  const base = file.replace(/\\/g, "/").split("/").pop();
  const stem = base.replace(/\.[^.]*$/, "").replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^[._]+/, "").slice(0, 80);
  return stem ? `${stem}.png` : null;
}

/**
 * A team of the career by id, wherever the game keeps it: the clubs (state.teams), the national teams of its World
 * Cup (state.intl.nations, ids from 90000) and the sides of a duel (state.duels.sides), as the game's teamById does.
 * Only state.teams was looked at before: a World Cup match after a club match kept the club match's names on the
 * board, the game's scoreboard and in the casters' mouths (a player's report, 2026-12-21).
 */
function teamOf(state, id) {
  if (!state || id == null) return null;
  const find = (list) => (Array.isArray(list) ? list.find((t) => t && t.id === id) || null : null);
  return find(state.teams) || find(state.intl && state.intl.nations) || find(state.duels && state.duels.sides) || null;
}

/**
 * The user's side of a fixture (a team id) or null: the game's own userSideId when it is handed over (opts.userSideId:
 * it knows the user's nation in a World Cup), else a side whose line-up has the user, else the user's club.
 */
function userSide(state, fx, userSideId) {
  if (!state || !fx) return null;
  if (typeof userSideId === "function") {
    try {
      const s = userSideId(state, fx);
      if (s === fx.homeId || s === fx.awayId) return s;
    } catch (e) {
      /* the fallbacks below */
    }
  }
  const uid = state.userPlayerId;
  if (uid != null) {
    for (const id of [fx.homeId, fx.awayId]) {
      const ids = fx.lineups && Array.isArray(fx.lineups[id]) ? fx.lineups[id] : null;
      if (ids && ids.includes(uid)) return id;
      const t = Number(id) >= 90000 ? teamOf(state, id) : null;
      if (t && ((Array.isArray(t.lineup) && t.lineup.includes(uid)) || (Array.isArray(t.playerIds) && t.playerIds.includes(uid)))) return id;
    }
  }
  const user = state.userTeamId;
  if (fx.homeId === user || fx.awayId === user) return user;
  return null;
}

/** is the home side blue (the user's side is always blue in the hub's matches; no side of the user: home is blue) */
function homeIsBlue(state, fx, userSideId) {
  const side = userSide(state, fx, userSideId);
  return side == null || side === fx.homeId;
}

function teamPart(t) {
  if (!t) return null;
  const cols = Array.isArray(t.colors) ? t.colors : [];
  const out = { name: String(t.name || "").slice(0, 64) };
  if (t.abbrev) out.tag = String(t.abbrev).slice(0, 5);
  const c1 = color(cols[0]);
  const c2 = color(cols[1]);
  if (c1) out.color = c1;
  if (c2) out.color2 = c2;
  const logo = logoName(t.logo);
  if (logo) out.logo = logo;
  return out;
}

/** a rank the ranked plugin put on its fixture: { de, en, icon } with a safe picture name, else null */
function rankOf(r) {
  if (!r || typeof r !== "object") return null;
  const icon = typeof r.icon === "string" && /^(rl\/)?[a-z]+(-[a-z]+)*(-[1-3])?$/.test(r.icon) ? r.icon : null;
  return { de: typeof r.de === "string" ? r.de : "", en: typeof r.en === "string" ? r.en : "", icon };
}

/**
 * The "board" command's payload for a match: the fixture `fixtureId` of the career in `state` (its series, its
 * competition), with the user's team blue when it plays (the human is always blue in the hub's matches).
 * A match the career has no fixture for (ranked, Kick Off) gets the design and what is known: the plugin uses
 * the game's own team names then. `opts`: { setting, lang ("de"/"en") }.
 */
function profile(state, fixtureId, opts = {}) {
  const lang = opts.lang === "en" ? "en" : "de";
  const fixtures = state && Array.isArray(state.fixtures) ? state.fixtures : [];
  const id = Number(fixtureId);
  const fx = Number.isFinite(id) ? fixtures.find((f) => f && f.id === id) : null;
  const events = state && Array.isArray(state.events) ? state.events : [];
  const ev = fx ? events.find((e) => e && e.id === fx.eventId) : null;
  const ranked = !!(fx && fx.rlcRanked);
  const sixMans = !!(fx && fx.rlcSixMans);
  const roadCup = !!(fx && fx.rlcRoadCup);
  const out = { design: choose(opts.setting, ranked || sixMans ? "ranked" : roadCup ? "cup" : ev ? ev.kind : opts.kind, ev ? ev.international : undefined) };
  if (design(opts.setting) === "ivory") out.ivory = true;
  if (Number.isFinite(id)) out.match = id;
  if (out.design === "off") {
    // our board draws nothing: "hubLine" says whether RL Career Hub's own score line stays (only for "hub")
    out.hubLine = design(opts.setting) === "hub";
    return out;
  }
  if (sixMans) {
    // RL6Mans (Road to Pro): Blue Team vs Orange Team (unless formed stacks), "RL6Mans" header (NEVER RLCS!)
    // Uses Ranked's exact rank-emblem crest logic (never tries to look up club logos for Blue Team / Orange Team!)
    const sm = fx.rlcSixMans;
    const blueName = sm.isStacks && sm.blueName ? String(sm.blueName).slice(0, 64) : lang === "de" ? "Team Blau" : "Blue Team";
    const orangeName = sm.isStacks && sm.orangeName ? String(sm.orangeName).slice(0, 64) : lang === "de" ? "Team Orange" : "Orange Team";
    out.blue = { name: blueName, tag: sm.isStacks && sm.blueTag ? String(sm.blueTag).slice(0, 5) : "BLUE", color: "#2f6fe0", color2: "#12305f" };
    out.orange = { name: orangeName, tag: sm.isStacks && sm.orangeTag ? String(sm.orangeTag).slice(0, 5) : "ORG", color: "#f08a24", color2: "#6a3608" };
    out.event = "RL6Mans";
    out.round = `Rank ${sm.rank || "C"}`;
    const SIX_DEFAULT_ICON = { E: "rl/champion-1", D: "rl/champion-3", C: "rl/grand-champion-1", B: "rl/grand-champion-2", A: "rl/grand-champion-3", S: "rl/supersonic-legend" };
    const fallbackIcon = SIX_DEFAULT_ICON[sm.rank] || "rl/grand-champion-1";
    const me = rankOf(sm.rankInfo) || { de: "", en: "", icon: fallbackIcon };
    const opp = rankOf(sm.oppInfo) || me;
    for (const [side, r] of [["blue", me], ["orange", opp]]) {
      if (!r || !r.icon) continue;
      out[side].logo = logoName(`rank_${r.icon.replace(/\//g, "_")}.png`);
      out[side].rankIcon = r.icon;
    }
    const bestOf = Math.max(1, Math.min(15, Number(fx.bestOf) || 5));
    if (bestOf > 1) {
      const games = Array.isArray(fx.games) ? fx.games.length : 0;
      out.series = { game: Math.min(bestOf, games + 1), bestOf, blue: Number(fx.homeWins) || 0, orange: Number(fx.awayWins) || 0 };
    }
    return out;
  }
  if (roadCup) {
    const rc = fx.rlcRoadCup;
    const myName = String(rc.myTeam || "Blue Team").slice(0, 64);
    const oppName = String(rc.oppTeam || "Orange Team").slice(0, 64);
    const myTag = String(rc.myTag || myName.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "BLU").slice(0, 5);
    const oppTag = String(rc.oppTag || oppName.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "ORG").slice(0, 5);
    const realOpp = rc.realClubId != null ? teamPart(teamOf(state, rc.realClubId)) : null;
    const realMine = rc.myClubId != null ? teamPart(teamOf(state, rc.myClubId)) : null;
    out.blue = realMine && !rc.mySolo
      ? { ...realMine, name: myName, tag: realMine.tag || myTag }
      : { name: myName, tag: myTag, color: "#2f6fe0", color2: "#12305f" };
    out.orange = realOpp && !rc.oppSolo
      ? { ...realOpp, name: oppName, tag: realOpp.tag || oppTag }
      : { name: oppName, tag: oppTag, color: "#f08a24", color2: "#6a3608" };
    if (rc.mySolo && rc.myRankIcon) {
      const r = rankOf({ icon: rc.myRankIcon });
      if (r && r.icon) {
        out.blue.logo = logoName(`rank_${r.icon.replace(/\//g, "_")}.png`);
        out.blue.rankIcon = r.icon;
      }
    }
    if (rc.oppSolo && rc.oppRankIcon) {
      const r = rankOf({ icon: rc.oppRankIcon });
      if (r && r.icon) {
        out.orange.logo = logoName(`rank_${r.icon.replace(/\//g, "_")}.png`);
        out.orange.rankIcon = r.icon;
      }
    }
    out.event = String(rc.eventTitle || (rc.tier === "G" ? "Community Tournament" : `${rc.tier}-Tier Cup`)).slice(0, 60);
    out.round = String(rc.stage || "Bracket").slice(0, 60);
    const bestOf = Math.max(1, Math.min(15, Number(fx.bestOf) || 3));
    if (bestOf > 1) {
      const games = Array.isArray(fx.games) ? fx.games.length : 0;
      out.series = { game: Math.min(bestOf, games + 1), bestOf, blue: Number(fx.homeWins) || 0, orange: Number(fx.awayWins) || 0 };
    }
    return out;
  }
  if (ranked) {
    // ranked (the ranked plugin): solo queue, no clubs. The fixture names your club and some club of an opponent
    // only for the game's bookkeeping, so the board shows the sides as Rocket League's ranked does
    const size = Math.max(1, Math.min(3, Number(fx.teamSize) || 1));
    out.blue = { name: lang === "de" ? "Blau" : "Blue", tag: lang === "de" ? "BLAU" : "BLUE", color: "#2f6fe0", color2: "#12305f" };
    out.orange = { name: "Orange", tag: "ORA", color: "#f08a24", color2: "#6a3608" };
    out.event = `Ranked ${size}v${size}`;
    // your rank with its division above the score ("RANKED 2V2 // CHAMPION I · DIV III"), the rank emblems as the
    // sides' crests: yours on blue, the opponents' average on orange (bm.js copies the pictures for the plugin)
    const me = rankOf(fx.rlcRanked.rank);
    const opp = rankOf(fx.rlcRanked.opp);
    const label = me && (me[lang] || me.en);
    if (label) out.round = String(label).slice(0, 60);
    for (const [side, r] of [["blue", me], ["orange", opp]]) {
      if (!r || !r.icon) continue;
      out[side].logo = logoName(`rank_${r.icon.replace(/\//g, "_")}.png`);
      out[side].rankIcon = r.icon;
    }
    const bestOf = Math.max(1, Math.min(15, Number(fx.bestOf) || 1));
    if (bestOf > 1) {
      const games = Array.isArray(fx.games) ? fx.games.length : 0;
      out.series = { game: Math.min(bestOf, games + 1), bestOf, blue: Number(fx.homeWins) || 0, orange: Number(fx.awayWins) || 0 };
    }
    return out;
  }
  if (fx && fx.rlcShow) {
    // a showmatch (the rivals plugin): two players, each in his club's colours and crest
    const players = Array.isArray(state.players) ? state.players : [];
    const byId = (id) => players.find((p) => p && p.id === id) || null;
    const you = byId(fx.rlcShow.uid != null ? fx.rlcShow.uid : state.userPlayerId);
    const pro = byId(fx.rlcShow.pid);
    const side = (pl, fallback) => {
      const club = pl ? teamPart(teamOf(state, pl.teamId)) : null;
      const name = pl ? String(pl.name || "").slice(0, 64) : fallback;
      const out = { ...(club || {}), name, tag: name.replace(/[^A-Za-z0-9]/g, "").slice(0, 4).toUpperCase() || "1V1" };
      return out;
    };
    out.blue = side(you, lang === "de" ? "Du" : "You");
    out.orange = side(pro, "?");
    // teammates: the same club colours on both sides would read as one team
    if (you && pro && you.teamId === pro.teamId) {
      out.orange.color = "#f08a24";
      out.orange.color2 = "#6a3608";
    }
    out.event = "Showmatch 1v1";
    const lvl = fx.rlcShow.level;
    if (lvl === "nemesis") out.round = lang === "de" ? "Erzfeind" : "Nemesis";
    else if (lvl === "rival") out.round = lang === "de" ? "Rivale" : "Rival";
    const bestOf = Math.max(1, Math.min(15, Number(fx.bestOf) || 1));
    if (bestOf > 1) {
      const games = Array.isArray(fx.games) ? fx.games.length : 0;
      out.series = { game: Math.min(bestOf, games + 1), bestOf, blue: Number(fx.homeWins) || 0, orange: Number(fx.awayWins) || 0 };
    }
    return out;
  }
  if (fx) {
    const homeBlue = homeIsBlue(state, fx, opts.userSideId);
    const blueId = homeBlue ? fx.homeId : fx.awayId;
    const orangeId = homeBlue ? fx.awayId : fx.homeId;
    const blue = teamPart(teamOf(state, blueId));
    const orange = teamPart(teamOf(state, orangeId));
    if (blue) out.blue = blue;
    if (orange) out.orange = orange;
    const bestOf = Math.max(1, Math.min(15, Number(fx.bestOf) || 1));
    const hw = Number(fx.homeWins) || 0;
    const aw = Number(fx.awayWins) || 0;
    const played = Array.isArray(fx.games) ? fx.games.length : hw + aw;
    out.series = {
      game: Math.min(bestOf, played + 1),
      bestOf,
      blue: homeBlue ? hw : aw,
      orange: homeBlue ? aw : hw,
    };
  }
  const eventName = ev && ev.name ? String(ev.name) : state && state.leagueName ? String(state.leagueName) : "";
  if (eventName) out.event = eventName.slice(0, 60);
  const stage = fx && STAGES[fx.stage];
  if (stage) out.round = stage[lang];
  return out;
}

/**
 * The team names on Rocket League's own scoreboard (the "team-names" command), as Rocket League does it: a team of
 * club mates is its club ("GHT"), anybody else is simply blue and orange. So a career fixture between two teams
 * (league, tournaments, Majors, national teams, Kick Off's two clubs) shows both teams' names; ranked (solo queue,
 * random mates), a showmatch (two players, no teams) and a match without a fixture show "Blue" / "Orange".
 * -> { match?, blue, orange } (names, never empty). Independent of the board's design: also with the game's scorebug.
 */
function teamNames(state, fixtureId, opts = {}) {
  const lang = opts.lang === "en" ? "en" : "de";
  const plain = { blue: lang === "de" ? "Blau" : "Blue", orange: "Orange" };
  const id = Number(fixtureId);
  const out = Number.isFinite(id) ? { match: id, ...plain } : { ...plain };
  const fixtures = state && Array.isArray(state.fixtures) ? state.fixtures : [];
  const fx = Number.isFinite(id) ? fixtures.find((f) => f && f.id === id) : null;
  if (!fx || fx.rlcRanked || fx.rlcShow) return out;
  if (fx.rlcSixMans) {
    const sm = fx.rlcSixMans;
    return {
      ...out,
      blue: sm.isStacks && sm.blueName ? String(sm.blueName).slice(0, 32) : lang === "de" ? "Team Blau" : "Blue Team",
      orange: sm.isStacks && sm.orangeName ? String(sm.orangeName).slice(0, 32) : lang === "de" ? "Team Orange" : "Orange Team",
    };
  }
  if (fx.rlcRoadCup) {
    return {
      ...out,
      blue: String(fx.rlcRoadCup.myTeam || out.blue).slice(0, 32),
      orange: String(fx.rlcRoadCup.oppTeam || out.orange).slice(0, 32),
    };
  }
  const homeBlue = homeIsBlue(state, fx, opts.userSideId);
  const nameOf = (teamId) => {
    const t = teamOf(state, teamId);
    const n = t ? String(t.name || t.abbrev || "").trim() : "";
    return n ? n.slice(0, 32) : null;
  };
  const blue = nameOf(homeBlue ? fx.homeId : fx.awayId);
  const orange = nameOf(homeBlue ? fx.awayId : fx.homeId);
  // both or none: one club against "Orange" would read as if the other side had no team
  if (blue && orange) {
    out.blue = blue;
    out.orange = orange;
  }
  return out;
}

/**
 * The names of the bots on each side of a match (the "bot-names" command): { match, mine, theirs } or null.
 * The same names, in the same order, as RL Career Hub gives the bots (its playMatch: the user's side without the user,
 * then the other club's line-up; ";" and '"' become spaces). The plugin puts the right one on every bot of each team,
 * which the game's own plugin does not do with Rocket League's built-in bots. g: the game's league functions
 * { sideLineup, userSideId, teamById, lineupFor, playerById }.
 */
function botNames(state, fixtureId, g = {}) {
  const id = Number(fixtureId);
  const fixtures = state && Array.isArray(state.fixtures) ? state.fixtures : [];
  const fx = Number.isFinite(id) ? fixtures.find((f) => f && f.id === id) : null;
  if (!fx || !g || typeof g.sideLineup !== "function" || typeof g.userSideId !== "function" || typeof g.teamById !== "function" || typeof g.lineupFor !== "function" || typeof g.playerById !== "function") return null;
  const clean = (n) => String(n == null ? "" : n).replace(/[;"]/g, " ").trim();
  const nameOf = (pid) => {
    const p = g.playerById(state, pid);
    return p ? clean(p.name) : "";
  };
  try {
    const side = g.userSideId(state, fx);
    if (side == null) return null;
    const mine = (g.sideLineup(state, fx) || []).filter((pid) => pid !== state.userPlayerId).map(nameOf).filter(Boolean);
    const other = g.teamById(state, fx.homeId === side ? fx.awayId : fx.homeId);
    const theirs = other ? (g.lineupFor(state, other, fx) || []).map(nameOf).filter(Boolean) : [];
    if (!mine.length && !theirs.length) return null;
    return { match: id, mine, theirs };
  } catch (e) {
    return null;
  }
}

// ---------------------------------------------------------------- the board for the friends in a co-op match
// Only the host's hub knows the career, so only the host's Rocket League had the board. The host shares it: the
// profile as "automatic" would draw it, and where each crest comes from (a picture of the game, which the friend's
// game copy has too, or a rank emblem of the core). The friend draws it in the design of its own setting.

const RANK_ICON = /^(rl\/)?[a-z]+(-[a-z]+)*(-[1-3])?$/;
const LOGO_FILE = /^[A-Za-z0-9 _.()&'+-]{1,120}\.(png|jpe?g|svg)$/i;

/**
 * What the host shares with its friends for the match: { profile, logos } or null (nothing to draw). The profile is
 * "automatic"'s, whatever the host's own setting (a host with the game's scorebug still gives its friends theirs).
 * logos: [{ name, rank }] (a rank emblem) or [{ name, file }] (a picture of the game, its file name only).
 */
function shareable(state, fixtureId, opts = {}) {
  const p = profile(state, fixtureId, { setting: "auto", lang: opts.lang, kind: opts.kind, userSideId: opts.userSideId });
  if (!p || p.design === "off" || (!p.blue && !p.orange)) return null;
  const teams = state && Array.isArray(state.teams) ? state.teams : [];
  const logos = [];
  for (const side of ["blue", "orange"]) {
    const t = p[side];
    if (!t) continue;
    if (t.rankIcon) {
      if (t.logo) logos.push({ name: t.logo, rank: t.rankIcon });
      delete t.rankIcon;
      continue;
    }
    if (!t.logo) continue;
    const own = teams.find((x) => x && logoName(x.logo) === t.logo);
    const file = own ? String(own.logo).replace(/\\/g, "/").split("/").pop() : "";
    if (file && LOGO_FILE.test(file)) logos.push({ name: t.logo, file });
    else delete t.logo;
  }
  return { profile: p, logos };
}

/** a team of a shared profile, as far as it is sound (it came from another PC) */
function cleanTeam(t) {
  if (!t || typeof t !== "object") return null;
  const name = typeof t.name === "string" ? t.name.slice(0, 64) : "";
  if (!name) return null;
  const out = { name };
  if (typeof t.tag === "string" && t.tag) out.tag = t.tag.slice(0, 5);
  const c1 = color(t.color);
  const c2 = color(t.color2);
  if (c1) out.color = c1;
  if (c2) out.color2 = c2;
  if (typeof t.logo === "string" && /^[A-Za-z0-9_-]{1,80}\.png$/.test(t.logo)) out.logo = t.logo;
  return out;
}

/**
 * The board a friend draws from what the host shared: { profile, logos } or null. `setting`: the friend's own
 * "Scoreboard" (the game's or the hub's score line: nothing; automatic: the host's competition decides; a design:
 * that one). Everything is checked again: a logo's name must be the one its source gives, so a peer can never
 * name another file.
 */
function forFriend(shared, setting) {
  const s = shared && typeof shared === "object" ? shared : null;
  const src = s && s.profile && typeof s.profile === "object" ? s.profile : null;
  if (!src) return null;
  const mine = design(setting);
  if (mine === "game" || mine === "hub") return null;
  const hostDesign = ["pro", "minimal", "cyber"].includes(src.design) ? src.design : "minimal";
  const out = { design: mine === "auto" ? hostDesign : choose(mine) };
  if (mine === "ivory") out.ivory = true;
  if (Number.isFinite(Number(src.match))) out.match = Math.trunc(Number(src.match));
  const blue = cleanTeam(src.blue);
  const orange = cleanTeam(src.orange);
  if (!blue && !orange) return null;
  if (blue) out.blue = blue;
  if (orange) out.orange = orange;
  const se = src.series && typeof src.series === "object" ? src.series : null;
  if (se) {
    const bestOf = Math.max(1, Math.min(15, Math.trunc(Number(se.bestOf)) || 1));
    const n = (v) => Math.max(0, Math.min(15, Math.trunc(Number(v)) || 0));
    out.series = { game: Math.max(1, Math.min(bestOf, Math.trunc(Number(se.game)) || 1)), bestOf, blue: n(se.blue), orange: n(se.orange) };
  }
  if (typeof src.event === "string" && src.event) out.event = src.event.slice(0, 60);
  if (typeof src.round === "string" && src.round) out.round = src.round.slice(0, 60);
  const wanted = new Set([out.blue && out.blue.logo, out.orange && out.orange.logo].filter(Boolean));
  const logos = [];
  for (const l of Array.isArray(s.logos) ? s.logos.slice(0, 4) : []) {
    if (!l || typeof l !== "object" || !wanted.has(l.name)) continue;
    if (typeof l.rank === "string" && RANK_ICON.test(l.rank) && logoName(`rank_${l.rank.replace(/\//g, "_")}.png`) === l.name) {
      logos.push({ name: l.name, rank: l.rank });
      wanted.delete(l.name);
    } else if (typeof l.file === "string" && LOGO_FILE.test(l.file) && logoName(l.file) === l.name) {
      logos.push({ name: l.name, file: l.file });
      wanted.delete(l.name);
    }
  }
  // a crest without a sound source: the tag in a badge
  for (const side of ["blue", "orange"]) if (out[side] && out[side].logo && wanted.has(out[side].logo)) delete out[side].logo;
  return { profile: out, logos };
}

const RANK_SHORT = ["B", "S", "G", "P", "D", "C", "GC"];
/** a rank's short form as players write it: "D3", "GC2", "SSL"; "" for none (i: 0 Bronze I .. 21 Supersonic Legend) */
const rankShort = (i) => (i === 21 ? "SSL" : i >= 0 && i < 21 ? RANK_SHORT[Math.floor(i / 3)] + ((i % 3) + 1) : "");

/** people of a match with an MMR, as they may come from another PC: { name (in the game), show (with the clan tag), mmr, i } */
function people(list) {
  return (Array.isArray(list) ? list : [])
    .slice(0, 8)
    .map((x) => {
      const name = x && typeof x.name === "string" ? x.name.trim().slice(0, 48) : "";
      const show = x && typeof x.show === "string" && x.show.endsWith(name) ? x.show.slice(0, 64) : name;
      const mmr = x && x.mmr != null ? Math.round(Number(x.mmr)) : NaN;
      const i = x && Number.isInteger(x.i) && x.i >= 0 && x.i <= 21 ? x.i : -1;
      return name && mmr > 0 && mmr < 10000 ? { name, show: show.endsWith(name) ? show : name, mmr, i } : null;
    })
    .filter(Boolean);
}

/**
 * The lines of Rocket League's own scoreboard (the "board-names" command): the MMR in front of every name, as the
 * BakkesMod plugins for it do online: "[1650] [GG] slipz". how: the setting "MMR on the Tab scoreboard" ("mmr",
 * "rank": "[GC2 1650] ...", "off"). Whoever has no MMR here (placement matches) keeps the plain name.
 */
function boardNames(list, how) {
  if (how === "off") return [];
  return people(list).map((x) => {
    const rank = how === "rank" ? rankShort(x.i) : "";
    return { name: x.name, shown: `[${rank ? rank + " " : ""}${x.mmr}] ${x.show}` };
  });
}

module.exports = { people, boardNames, rankShort, DESIGNS, DEFAULT, SETTING, STAGES, design, choose, color, logoName, teamOf, userSide, profile, teamNames, botNames, shareable, forFriend };
