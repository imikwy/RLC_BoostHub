"use strict";

/**
 * Hosted tournaments (pure logic, no game access).
 *
 * The user's org hosts its own event: presets (EWC, World Cup, Worlds, Major, Open, Invitational, 1v1, 2v2,
 * custom, random), a field by ranking / regions / own picks / random, formats from the events engine (single and
 * double elimination, round robin and GSL groups, Swiss, an Open's qualifier), series lengths per stage, dates on
 * the career's calendar, online or LAN, production, prize pool and its split, and a real-life budget: costs
 * (prize pool, production, venue, staff, travel, licence, marketing, reserve) against income (sponsors, tickets,
 * stream and media, merch, entry fees).
 *
 * The life of a tournament: announced (deposit paid, invitations and sponsor offers by mail) -> running (rest paid
 * at the start, the engine's stages played as the game's fixtures) -> done (prizes, real income, money sheet,
 * fame, relations, memory) or cancelled (part of the deposit back).
 *
 * Everything that talks to the game goes through `env.fx` (main.js), so all of it runs on a made-up career.
 * Money is the career's money: base amounts are real dollars times `env.scale` (bigger for "game money" saves).
 */

const E = require("../ewc/engine");
const MIX = require("./mixed");
const { addDays, daysBetween, cmpDate } = E.dates;
const LIB = E.bracketLib(null);

const L = (de, en) => ({ de, en });
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const round = (v, step) => Math.round(v / step) * step;
const STORE_VERSION = 1;

// ------------------------------------------------------------------ numbers (real dollars; times the career's scale)

/** production: setup once, per day; reach of the stream, money per viewer, media rights per day, how good it looks, marketing */
const PRODUCTION = {
  basic: { setup: 1000, day: 2000, reach: 0.6, monet: 0.6, rights: 0, score: 0.4, marketing: 1000 },
  pro: { setup: 8000, day: 12000, reach: 1.0, monet: 1.0, rights: 5000, score: 0.7, marketing: 8000 },
  premium: { setup: 35000, day: 40000, reach: 1.3, monet: 1.3, rights: 25000, score: 1.0, marketing: 30000 },
};
/** LAN venues: setup (stage, build), rent per day, seats, average ticket */
const VENUE = {
  hall: { setup: 20000, day: 12000, cap: 1200, price: 20, fill: 1.0 },
  arena: { setup: 100000, day: 60000, cap: 6000, price: 35, fill: 0.95 },
  stadium: { setup: 250000, day: 150000, cap: 15000, price: 50, fill: 0.85 },
};
const STAFF = { day: 1000, perTeamDay: 80, lan: 2.5 };
const TRAVEL = { flightHome: 600, flightAway: 1800, hotelNight: 180 };
const LICENCE = { base: 1000, share: 0.04 };
const MARKETING_SHARE = 0.02;
const RESERVE_SHARE = 0.03;
/** the setting "easy money": costs and income */
const EASY = { cost: 0.85, income: 1.15 };
/**
 * Income: a host "carries" a prize pool when it has reachPerDollar followers per dollar of it (at least minReach);
 * sponsors then pay shareBase of the pool, shareSlope more (or less) per doubling of that standing.
 */
const INCOME_K = { reachPerDollar: 0.4, minReach: 5000, shareBase: 0.96, shareSlope: 0.2, prestigeShare: 0.5, coverMax: 1.12, othersCounted: 0.7, minOpen: 0.2, credBase: 0.6, credSlope: 0.3, shareMin: 0.05, shareMax: 1.08, starFollowers: 150000, rightsViewers: 25000 };
/** prize per club a field of this size and team size needs at least (online; a LAN needs 2.5x) */
const MIN_PER_TEAM = 500;
const SIZE_FACTOR = { 1: 0.4, 2: 0.7, 3: 1 };
const VIEW_FACTOR = { 1: 0.7, 2: 0.8, 3: 1 };
/** share of the costs paid when announcing: licence, a quarter of production/venue/marketing, a quarter of the prize pool */
const DEPOSIT = { fixed: 0.25, prize: 0.25 };
/** cancelled this many days (or more) before the start: half of the paid production/venue/marketing comes back */
const REFUND_DAYS = 14;
const MIN_LEAD = 7;
const MIN_FIELD = 4;
const MAX_FIELD = 64;
const SIZES = [4, 6, 8, 12, 16, 24, 32, 64];
const BO = [1, 3, 5, 7];
const DIST = {
  top: [{ from: 1, to: 1, share: 50 }, { from: 2, to: 2, share: 25 }, { from: 3, to: 4, share: 15 }, { from: 5, to: 8, share: 10 }],
  balanced: [{ from: 1, to: 1, share: 35 }, { from: 2, to: 2, share: 20 }, { from: 3, to: 4, share: 18 }, { from: 5, to: 8, share: 17 }, { from: 9, to: 16, share: 10 }],
  wide: [{ from: 1, to: 1, share: 25 }, { from: 2, to: 2, share: 15 }, { from: 3, to: 4, share: 15 }, { from: 5, to: 8, share: 18 }, { from: 9, to: 16, share: 17 }, { from: 17, to: 32, share: 10 }],
};
const CUSTOM_BANDS = [[1, 1], [2, 2], [3, 4], [5, 8], [9, 16], [17, 32], [33, 64]];
const SPONSOR_TIERS = [
  { tier: "title", share: 0.45 },
  { tier: "main", share: 0.25 },
  { tier: "partner", share: 0.15 },
  { tier: "supplier", share: 0.15 },
];
/** made-up brands (no real companies) */
const SPONSOR_NAMES = ["Northwind Energy", "Pixelforge", "Velocity Gear", "Apex Hydration", "Nimbus Hosting", "Kraken Peripherals", "Solaris Mobile", "Ironclad Insurance", "Helix Labs", "Orbit Snacks", "Vanta Apparel", "Quantum Seats", "Bluepeak Bank", "Torque Motors", "Lumen Displays", "Cobalt Telecom"];

// ------------------------------------------------------------------ presets

const PRESET_KEYS = ["ewc", "worldcup", "worlds", "major", "open", "invitational", "duel1", "duel2", "custom"];
const PRESETS = {
  ewc: {
    name: L("Esports-World-Cup-Stil", "Esports World Cup style"),
    about: L("16 Teams, zwei GSL-Gruppen, Playoffs mit Spiel um Platz 3, grosse Bühne.", "16 teams, two GSL groups, playoffs with a third place match, a big stage."),
    prestige: 1.25,
    cfg: { teamSize: 3, size: 16, format: { type: "groups", groupKind: "gsl", groups: 2, advance: 4, playoff: "se", third: true, reset: true }, bo: { groups: 5, playoffs: 7, semi: 7, final: 7 }, lan: true, venue: "stadium", production: "premium", prize: 1000000, dist: "top", invite: { mode: "regions" } },
  },
  worldcup: {
    name: L("World Cup (Nationalteams)", "World Cup (national teams)"),
    about: L("Die Nationen der Karriere mit ihren besten Spielern: vier Gruppen, dann K.-o.", "The career's nations with their best players: four groups, then knockout."),
    prestige: 1.3,
    cfg: { teamSize: 3, size: 16, nations: true, includeOwn: false, format: { type: "groups", groupKind: "rr", groups: 4, advance: 2, playoff: "se", third: true }, bo: { groups: 5, playoffs: 7, semi: 7, final: 7 }, lan: true, venue: "stadium", production: "premium", prize: 500000, dist: "balanced", invite: { mode: "ranking" } },
  },
  worlds: {
    name: L("Worlds-Stil", "Worlds style"),
    about: L("16 Teams im Swiss-System (3 Siege weiter, 3 Niederlagen raus), dann 8 im K.-o.", "16 teams in a Swiss stage (3 wins through, 3 losses out), then 8 in knockout."),
    prestige: 1.3,
    cfg: { teamSize: 3, size: 16, format: { type: "swiss", wins: 3, losses: 3, playoff: "se", third: false }, bo: { swiss: 5, playoffs: 7, semi: 7, final: 7 }, lan: true, venue: "stadium", production: "premium", prize: 1000000, dist: "top", invite: { mode: "ranking" } },
  },
  major: {
    name: L("Major-Stil", "Major style"),
    about: L("16 Teams, Swiss-Phase und Playoffs in der Arena.", "16 teams, a Swiss stage and playoffs in an arena."),
    prestige: 1.15,
    cfg: { teamSize: 3, size: 16, format: { type: "swiss", wins: 3, losses: 3, playoff: "se", third: false }, bo: { swiss: 5, playoffs: 7, semi: 7, final: 7 }, lan: true, venue: "arena", production: "pro", prize: 300000, dist: "balanced", invite: { mode: "ranking" } },
  },
  open: {
    name: L("Open", "Open"),
    about: L("Grosses offenes Feld: K.-o.-Qualifikation, Swiss, Playoffs. Online, mit Startgeld.", "A big open field: knockout qualifier, Swiss, playoffs. Online, with an entry fee."),
    prestige: 0.85,
    cfg: { teamSize: 3, size: 32, format: { type: "open", cutTo: 16, wins: 3, losses: 3, playoff: "se", third: false }, bo: { qualifier: 1, swiss: 3, playoffs: 5, semi: 5, final: 7 }, lan: false, venue: "hall", production: "pro", prize: 50000, dist: "wide", entryFee: 200, invite: { mode: "ranking" } },
  },
  invitational: {
    name: L("Invitational", "Invitational"),
    about: L("8 eingeladene Topteams, Double Elimination mit Bracket-Reset.", "8 invited top teams, double elimination with a bracket reset."),
    prestige: 1.0,
    cfg: { teamSize: 3, size: 8, format: { type: "de", reset: true }, bo: { playoffs: 5, semi: 5, final: 7 }, lan: true, venue: "hall", production: "pro", prize: 200000, dist: "top", invite: { mode: "ranking" } },
  },
  duel1: {
    name: L("1v1-Turnier", "1v1 tournament"),
    about: L("Die besten Einzelspieler, Double Elimination.", "The best solo players, double elimination."),
    prestige: 0.7,
    cfg: { teamSize: 1, size: 16, format: { type: "de", reset: true }, bo: { playoffs: 5, semi: 5, final: 7 }, lan: false, venue: "hall", production: "pro", prize: 25000, dist: "top", invite: { mode: "ranking" } },
  },
  duel2: {
    name: L("2v2-Turnier", "2v2 tournament"),
    about: L("Duos der Clubs: vier Gruppen, dann K.-o.", "The clubs' duos: four groups, then knockout."),
    prestige: 0.75,
    cfg: { teamSize: 2, size: 16, format: { type: "groups", groupKind: "rr", groups: 4, advance: 2, playoff: "se", third: false }, bo: { groups: 3, playoffs: 5, semi: 5, final: 5 }, lan: false, venue: "hall", production: "pro", prize: 50000, dist: "balanced", invite: { mode: "ranking" } },
  },
  custom: {
    name: L("Eigenes Format", "Custom"),
    about: L("Alles selbst einstellen.", "Set everything yourself."),
    prestige: 1.0,
    cfg: { teamSize: 3, size: 16, format: { type: "se", third: true }, bo: { playoffs: 3, semi: 5, final: 5 }, lan: false, venue: "hall", production: "basic", prize: 20000, dist: "balanced", invite: { mode: "ranking" } },
  },
};

// "qualifier": a knockout that stops when `through` clubs are left (the played qualifier of an RLCS Open, made by
// openQualifier below; not offered when the user makes a tournament)
// "ladder" (the gauntlet), "lives" and "clash" are the show formats without an upper and lower bracket (engine.js)
const FORMAT_TYPES = ["se", "de", "groups", "swiss", "open", "league", "ladder", "lives", "clash", "qualifier"];

/** a full config with every field (defaults from the preset, then what the user changed) */
function baseConfig(preset) {
  const p = PRESETS[preset] || PRESETS.custom;
  const c = JSON.parse(JSON.stringify(p.cfg));
  return normalize(Object.assign({ preset: PRESETS[preset] ? preset : "custom" }, c)).cfg;
}

/** a preset's config in the career's money (presets are in real dollars) */
function presetConfig(preset, scale) {
  const c = baseConfig(preset);
  const k = scale || 1;
  c.prize = Math.round(c.prize * k);
  c.entryFee = Math.round(c.entryFee * k);
  return c;
}

/**
 * Check and complete a config. Returns { cfg, errors: [key], warnings: [key] } (keys of TEXT.check).
 * cfg: { preset, name, teamSize, size, nations, includeOwn, invite: { mode, regions, picks }, seeding,
 *   format: { type, groupKind, groups, advance, wins, losses, cutTo, playoff, third, reset },
 *   bo: { qualifier, groups, swiss, playoffs, semi, final }, days: [per stage] | null, startDate,
 *   lan, venue, production, prize, dist, custom: [percent per band], entryFee, lineup: [player ids], smallPlay }
 */
function normalize(input) {
  const c = JSON.parse(JSON.stringify(input || {}));
  const errors = [];
  const warnings = [];
  c.preset = PRESETS[c.preset] ? c.preset : "custom";
  c.teamSize = [1, 2, 3].includes(Number(c.teamSize)) ? Number(c.teamSize) : 3;
  c.size = clamp(Math.round(Number(c.size) || 16), MIN_FIELD, MAX_FIELD);
  c.nations = !!c.nations;
  if (c.nations) c.teamSize = 3;
  c.includeOwn = c.nations ? false : c.includeOwn !== false;
  c.invite = Object.assign({ mode: "ranking", regions: [], picks: [] }, c.invite || {});
  if (!["ranking", "regions", "pick", "random"].includes(c.invite.mode)) c.invite.mode = "ranking";
  c.invite.regions = Array.isArray(c.invite.regions) ? c.invite.regions.filter((r) => typeof r === "string") : [];
  c.invite.picks = Array.isArray(c.invite.picks) ? c.invite.picks.map(Number).filter((x) => Number.isFinite(x)) : [];
  c.seeding = ["ranking", "random", "manual"].includes(c.seeding) ? c.seeding : "ranking";
  const f = (c.format = Object.assign({ type: "se", groupKind: "rr", groups: 4, advance: 2, wins: 3, losses: 3, cutTo: 16, lives: 2, playoff: "se", third: true, reset: true }, c.format || {}));
  if (!FORMAT_TYPES.includes(f.type)) f.type = "se";
  f.groupKind = f.groupKind === "gsl" ? "gsl" : "rr";
  f.playoff = ["de", "ladder"].includes(f.playoff) ? f.playoff : "se";
  f.lives = clamp(Math.round(Number(f.lives) || 2), 2, 3);
  f.third = !!f.third;
  f.reset = f.reset !== false;
  f.wins = clamp(Math.round(Number(f.wins) || 3), 2, 4);
  f.losses = clamp(Math.round(Number(f.losses) || f.wins), 2, 4);
  f.groups = clamp(Math.round(Number(f.groups) || 4), 1, 8);
  f.advance = clamp(Math.round(Number(f.advance) || 2), 1, 8);
  f.cutTo = [8, 16, 32].includes(Number(f.cutTo)) ? Number(f.cutTo) : 16;
  f.through = clamp(Math.round(Number(f.through) || 4), 1, Math.max(1, c.size - 1));
  // what the field size allows
  if (f.type === "de" && c.size < 4) f.type = "se";
  if (f.type === "swiss" && c.size < 8) {
    f.type = "se";
    warnings.push("swissSmall");
  }
  if (f.type === "open" && c.size < 32) {
    f.type = "swiss";
    warnings.push("openSmall");
  }
  if (f.type === "open" && f.cutTo >= c.size) f.cutTo = c.size / 2 >= 8 ? Math.min(16, c.size / 2) : 8;
  if ((f.type === "ladder" && c.size > 10) || (f.type === "lives" && c.size > 16) || (f.type === "clash" && (c.size > 12 || c.size % 2))) {
    f.type = "se";
    warnings.push("showSize");
  }
  if (f.type === "league" && c.size > 10) {
    f.type = "groups";
    warnings.push("leagueBig");
  }
  if (f.type === "groups") {
    f.groups = clamp(f.groups, 1, Math.max(1, Math.floor(c.size / 3)));
    const per = Math.ceil(c.size / f.groups);
    if (f.groupKind === "gsl" && !(c.size % f.groups === 0 && (per === 4 || per === 8))) {
      f.groupKind = "rr";
      warnings.push("gslSize");
    }
    if (f.groupKind === "gsl") f.advance = per === 8 ? 4 : 2;
    f.advance = clamp(f.advance, 1, Math.max(1, Math.floor(c.size / f.groups) - 1));
    if (f.groups * f.advance < 2) f.advance = 2;
  }
  const bo = (c.bo = Object.assign({ qualifier: 1, groups: 3, swiss: 3, playoffs: 3, semi: 5, final: 5 }, c.bo || {}));
  for (const k of Object.keys(bo)) if (!BO.includes(Number(bo[k]))) bo[k] = 3;
  for (const k of Object.keys(bo)) bo[k] = Number(bo[k]);
  c.lan = !!c.lan;
  c.venue = VENUE[c.venue] ? c.venue : "hall";
  c.production = PRODUCTION[c.production] ? c.production : "basic";
  c.prize = Math.max(0, Math.round(Number(c.prize) || 0));
  c.dist = DIST[c.dist] || c.dist === "custom" ? c.dist : "balanced";
  if (c.dist === "custom") {
    // one share per place band of the chosen format (Swiss + 8 SE: 1, 2, 3-4, 5-8, 9-11, 12-14, 15-16); when the
    // format or the field changes, the shares are carried over to its new bands
    const fb = formatBands(c, c.size);
    const key = bandsKey(fb);
    const had = Array.isArray(c.custom) ? c.custom.map((x) => Math.max(0, Math.round(Number(x) || 0))) : null;
    // shares of other bands: an earlier format (customKey) or a save from before the format's bands (7 fixed bands)
    const from = c.customKey && c.customKey !== key ? parseBandsKey(c.customKey) : !c.customKey && had && had.length === CUSTOM_BANDS.length && fb.length !== CUSTOM_BANDS.length ? CUSTOM_BANDS : null;
    const whole = had && had.reduce((a, b) => a + b, 0) === 100;
    if (!had) c.custom = toHundred(presetBands("balanced", fb, c.size).map((b) => b.share));
    else if (from) c.custom = whole ? toHundred(carryShares(had, from, fb, c.size)) : carryShares(had, from, fb, c.size).map((x) => Math.round(x));
    else c.custom = had;
    while (c.custom.length < fb.length) c.custom.push(0);
    c.custom = c.custom.slice(0, fb.length);
    c.customKey = key;
    if (c.custom.reduce((a, b) => a + b, 0) !== 100) errors.push("customSum");
  } else delete c.customKey;
  c.entryFee = Math.max(0, Math.round(Number(c.entryFee) || 0));
  // a season circuit event (circuit.js) may spread a stage over weeks: the Club League plays one match day a week
  c.circuit = !!c.circuit;
  c.days = Array.isArray(c.days) ? c.days.map((d) => clamp(Math.round(Number(d) || 1), 1, c.circuit ? 70 : 10)) : null;
  c.lineup = Array.isArray(c.lineup) ? c.lineup.map(Number).filter((x) => Number.isFinite(x)) : [];
  c.name = String(c.name || "").trim().slice(0, 60);
  if (c.teamSize < 3) warnings.push("small");
  return { cfg: c, errors, warnings };
}

// ------------------------------------------------------------------ formats -> stages and days

const PER_DAY = { 1: 5, 3: 3, 5: 2, 7: 2 };

/** the stages of a config for a field of n: [{ key, type, ..., bo, waves, expect (clubs in it) }] */
function stagesFor(cfg, n) {
  const f = cfg.format;
  const bo = cfg.bo;
  const playoffs = (size) => ({ key: "p", type: f.playoff === "ladder" && size > 8 ? "se" : f.playoff, third: f.third, reset: f.reset, bo: { all: bo.playoffs, semi: bo.semi, final: bo.final, third: bo.semi }, expect: size });
  let st;
  if (f.type === "se") st = [{ key: "p", type: "se", third: f.third, bo: { all: bo.playoffs, semi: bo.semi, final: bo.final, third: bo.semi }, expect: n }];
  else if (f.type === "de") st = [{ key: "p", type: "de", reset: f.reset, bo: { all: bo.playoffs, semi: bo.semi, final: bo.final }, expect: n }];
  else if (f.type === "ladder") st = [{ key: "l", type: "ladder", bo: { all: bo.playoffs, semi: bo.semi, final: bo.final }, expect: n }];
  else if (f.type === "lives") st = [{ key: "v", type: "lives", lives: f.lives, bo: { all: bo.swiss, semi: bo.semi, final: bo.final }, expect: n }];
  else if (f.type === "clash") st = [{ key: "c", type: "clash", bo: { all: bo.groups, final: bo.final }, expect: n }];
  else if (f.type === "league") st = [{ key: "g", type: "rr", groups: 1, bo: { all: bo.groups }, expect: n }];
  else if (f.type === "qualifier") st = [{ key: "q", type: "se", advance: Math.min(f.through, Math.max(1, n - 1)), bo: { all: bo.qualifier }, expect: n }];
  else if (f.type === "groups") {
    const per = Math.ceil(n / f.groups);
    const adv = f.groupKind === "gsl" ? (per >= 8 ? 4 : 2) : Math.min(f.advance, Math.max(1, per - 1));
    const through = Math.max(2, f.groups * adv);
    st = [{ key: "g", type: f.groupKind, groups: f.groups, advance: adv, bo: { all: bo.groups }, expect: n }];
    if (f.groups > 1 || through < n) st.push(playoffs(through));
    else st[0].type = "rr";
  } else if (f.type === "swiss") st = [{ key: "s", type: "swiss", wins: f.wins, losses: f.losses, bo: { all: bo.swiss }, expect: n }, playoffs(Math.max(2, Math.floor(n / 2)))];
  else {
    // the qualifier cuts to a power of two; a field too small for it starts with the Swiss stage
    let cut = 1;
    while (cut * 2 <= Math.min(f.cutTo, Math.floor(n / 2))) cut *= 2;
    if (cut < 8) return stagesFor(Object.assign({}, cfg, { format: Object.assign({}, f, { type: n >= 8 ? "swiss" : "se" }) }), n);
    st = [
      { key: "q", type: "se", advance: cut, bo: { all: bo.qualifier }, expect: n },
      { key: "s", type: "swiss", wins: f.wins, losses: f.losses, bo: { all: bo.swiss }, expect: cut },
      playoffs(Math.max(2, Math.floor(cut / 2))),
    ];
  }
  for (const s of st) {
    s.waves = E.stageWaves(s, s.expect);
    const maxBo = Math.max(...Object.values(s.bo).filter(Boolean));
    // 1v1 and 2v2 games are quicker: more rounds fit into a day
    const perDay = (PER_DAY[maxBo] || 2) * (cfg.teamSize === 1 ? 2 : cfg.teamSize === 2 ? 1.5 : 1);
    s.autoDays = clamp(Math.ceil(s.waves / perDay), 1, 6);
  }
  return st;
}

/** stages with their days (the user's days per stage, else the computed ones) and the total */
function schedule(cfg, n) {
  const st = stagesFor(cfg, n);
  let at = 0;
  st.forEach((s, i) => {
    s.days = cfg.days && cfg.days[i] ? cfg.days[i] : s.autoDays;
    s.from = at;
    s.to = at + s.days - 1;
    at += s.days;
  });
  return { stages: st, days: at };
}

// ------------------------------------------------------------------ the career's clubs

const teamOf = (state, id) => (state.teams || []).find((t) => t && t.id === id) || (state.intl && Array.isArray(state.intl.nations) ? state.intl.nations.find((t) => t && t.id === id) : null) || null;
const userRegionOf = (state) => {
  const t = (state.teams || []).find((x) => x && x.id === state.userTeamId);
  return t ? t.region || null : null;
};
const playerOf = (state, id) => (state.players || []).find((p) => p && p.id === id) || null;
const active = (state, ids) => (ids || []).map((id) => playerOf(state, id)).filter((p) => p && !p.retired);
const ratingOf = (p) => (Number(p.rating) || 0) + (Number(p.form) || 0);

/** the best `size` players of a club (the user is always in his club's line-up in a player career) */
function lineupOf(state, team, size, forced) {
  const ps = active(state, team.playerIds).sort((a, b) => ratingOf(b) - ratingOf(a) || a.id - b.id);
  let ids = ps.map((p) => p.id);
  const keep = (forced || []).filter((id) => ids.includes(id));
  ids = keep.concat(ids.filter((id) => !keep.includes(id))).slice(0, size);
  return ids;
}

function levelOf(state, ids) {
  const ps = active(state, ids);
  return ps.length ? ps.reduce((a, p) => a + ratingOf(p), 0) / ps.length : 0;
}

/** clubs that can take part: no national or duel sides, a region, enough players */
function candidates(state, teamSize) {
  const pts = (id) => (state.ranking && Number(state.ranking[id])) || 0;
  const list = (state.teams || [])
    .filter((t) => t && !t.national && !t.duelSide && t.region && active(state, t.playerIds).length >= Math.max(teamSize, 1))
    .map((t) => {
      const lineup = lineupOf(state, t, teamSize, t.id === state.userTeamId && state.userPlayerId != null && state.mode === "player" ? [state.userPlayerId] : null);
      return { id: t.id, name: t.name, abbrev: t.abbrev || "", region: t.region, followers: Math.max(0, Number(t.followers) || 0), points: pts(t.id), level: Math.round(levelOf(state, lineupOf(state, t, 3)) * 10) / 10, lineupLevel: Math.round(levelOf(state, lineup) * 10) / 10, own: t.id === state.userTeamId };
    })
    .sort((a, b) => b.points - a.points || b.level - a.level || a.id - b.id);
  list.forEach((c, i) => (c.rank = i + 1));
  return list;
}

/** the career's nations with enough players for a World Cup (null: the career has no nations) */
function nationCandidates(state, size) {
  const nations = state.intl && Array.isArray(state.intl.nations) ? state.intl.nations : null;
  if (!nations || nations.length < MIN_FIELD) return null;
  const out = [];
  for (const n of nations) {
    const key = n.nation || n.name;
    const ps = (state.players || []).filter((p) => p && !p.retired && p.nation === key).sort((a, b) => ratingOf(b) - ratingOf(a) || a.id - b.id);
    if (ps.length < size) continue;
    const lineup = ps.slice(0, size).map((p) => p.id);
    out.push({ id: n.id, name: n.name, abbrev: n.abbrev || "", region: n.region || "", followers: ps.slice(0, size).reduce((a, p) => a + (Number(p.followers) || 0), 0), points: 0, level: Math.round(levelOf(state, lineup) * 10) / 10, lineup, nation: true });
  }
  out.sort((a, b) => b.level - a.level || a.id - b.id);
  out.forEach((c, i) => (c.rank = i + 1));
  return out;
}

/** a repeatable shuffle */
function shuffled(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Who gets invited: the wanted field (in invitation order) and the reserve (replacements for declines).
 * cands: from candidates()/nationCandidates(). ownId: the user's club (or null).
 */
function inviteList(cfg, cands, ownId, rand) {
  const byId = new Map(cands.map((c) => [c.id, c]));
  const want = cfg.size;
  const list = [];
  const add = (id) => {
    if (byId.has(id) && !list.includes(id)) list.push(id);
  };
  if (cfg.includeOwn && ownId != null && byId.has(ownId)) add(ownId);
  const regions = cfg.invite.regions && cfg.invite.regions.length ? new Set(cfg.invite.regions) : null;
  const pool = cands.filter((c) => !regions || regions.has(c.region));
  let order;
  if (cfg.invite.mode === "pick") {
    for (const id of cfg.invite.picks) if (list.length < want) add(id);
    order = pool.map((c) => c.id);
  } else if (cfg.invite.mode === "random") order = shuffled(pool.map((c) => c.id), rand || Math.random);
  else if (cfg.invite.mode === "regions" && regions && regions.size > 1) {
    // round robin over the regions, each by its ranking
    const lanes = [...regions].map((r) => pool.filter((c) => c.region === r).map((c) => c.id));
    order = [];
    for (let i = 0; order.length < pool.length && i < 200; i++) for (const lane of lanes) if (lane[i] != null) order.push(lane[i]);
  } else order = pool.map((c) => c.id);
  for (const id of order) if (list.length < want) add(id);
  const reserve = order.filter((id) => !list.includes(id)).slice(0, Math.max(8, want * 2));
  return { list, reserve };
}

/** the field in seed order at the draw */
function seedField(cfg, accepted, cands, inviteOrder, rand) {
  const byId = new Map(cands.map((c) => [c.id, c]));
  if (cfg.seeding === "random") return shuffled(accepted, rand || Math.random);
  if (cfg.seeding === "manual") return accepted.slice().sort((a, b) => inviteOrder.indexOf(a) - inviteOrder.indexOf(b));
  return accepted.slice().sort((a, b) => ((byId.get(a) || {}).rank || 999) - ((byId.get(b) || {}).rank || 999) || a - b);
}

// ------------------------------------------------------------------ the calendar and clashes

/** a period overlaps another */
const overlaps = (a1, a2, b1, b2) => cmpDate(a1, b2) <= 0 && cmpDate(b1, a2) <= 0;

/**
 * The season's dates the user plans around: the game's RLCS events, its 1v1/2v2 events and World Cup, the
 * events of other plugins (engine calendar) and the user's own tournaments.
 * Returns [{ id, kind, name, startDate, endDate, region, big, source }].
 */
function seasonCalendar(state, extra) {
  const out = [];
  const region = userRegionOf(state) || null;
  for (const e of state.events || []) {
    if (!e || !e.startDate) continue;
    out.push({ id: `g${e.id}`, kind: e.kind || "event", name: e.name || e.kind, startDate: e.startDate, endDate: e.endDate || e.startDate, region: e.regionId || (e.kind === "open" ? region : null), big: ["major", "worlds", "lcq"].includes(e.kind), source: "game" });
  }
  const duels = state.duels && Array.isArray(state.duels.events) ? state.duels.events : [];
  for (const e of duels) {
    if (!e || !e.startDate) continue;
    if (e.kind === "open" && e.regionId && region && e.regionId !== region) continue;
    out.push({ id: `d${e.id}`, kind: `duel${e.mode || 1}`, name: e.name, startDate: e.startDate, endDate: e.endDate || e.startDate, region: e.regionId || null, big: e.kind === "finals", source: "game" });
  }
  const cups = state.intl && Array.isArray(state.intl.cups) ? state.intl.cups : [];
  for (const c of cups) if (c && c.startDate) out.push({ id: `w${c.id}`, kind: "worldcup", name: c.name, startDate: c.startDate, endDate: c.endDate || c.startDate, region: null, big: true, source: "game" });
  for (const e of extra || []) if (e && e.startDate) out.push(Object.assign({ region: null, big: false, source: "plugin" }, e));
  return out.sort((a, b) => cmpDate(a.startDate, b.startDate));
}

/** the last day a tournament may end on: the season's last known event (+ a week), else 300 days ahead */
function seasonEnd(state, cal) {
  let last = null;
  for (const e of cal || []) if (e.source === "game" && (!last || cmpDate(e.endDate, last) > 0)) last = e.endDate;
  return last ? addDays(last, 7) : addDays(state.currentDate, 300);
}

/** the user's club's own unplayed matches in a period */
function ownFixtures(state, from, to, teamId) {
  return (state.fixtures || []).filter((f) => f && !f.played && (f.homeId === teamId || f.awayId === teamId) && cmpDate(f.date, from) >= 0 && cmpDate(f.date, to) <= 0 && !(f.rlcEvent && f.rlcEvent.owner === "tournaments"));
}

/**
 * What clashes with a planned period: { fixtures: [date], events: [{ name, kind, big, mine }], blocking: bool }.
 * blocking: the user's club plays in the tournament and already has a match on those days, or another own
 * tournament runs then.
 */
function clashes(state, cfg, from, to, cal, ownTours) {
  const own = state.userTeamId;
  const fx = cfg.includeOwn && !cfg.nations ? ownFixtures(state, from, to, own).map((f) => f.date) : [];
  const evs = (cal || []).filter((e) => overlaps(from, to, e.startDate, e.endDate) && e.source !== "self");
  const events = evs.map((e) => ({ name: e.name, kind: e.kind, big: !!e.big, mine: !!e.region && e.region === userRegionOf(state) }));
  const tours = (ownTours || []).filter((t) => overlaps(from, to, t.startDate, t.endDate));
  return { fixtures: [...new Set(fx)], events, tours: tours.map((t) => t.name), blocking: fx.length > 0 || tours.length > 0 };
}

/** is a club busy in a period: "fixture" (a match), "event" (its region's event or a drawn field), "big" (a LAN of the top), null */
function busyOf(state, teamId, region, from, to, cal, rank) {
  if ((state.fixtures || []).some((f) => f && !f.played && (f.homeId === teamId || f.awayId === teamId) && cmpDate(f.date, from) >= 0 && cmpDate(f.date, to) <= 0)) return "fixture";
  for (const e of state.events || []) {
    if (!e || !e.startDate || !overlaps(from, to, e.startDate, e.endDate || e.startDate)) continue;
    if (Array.isArray(e.field) && e.field.includes(teamId)) return "event";
    if (e.kind === "open" && (!e.regionId || e.regionId === region) && region === userRegionOf(state)) return "event";
    if (["major", "worlds", "lcq"].includes(e.kind) && rank != null && rank <= 16) return "big";
  }
  const re = state.regionEvents && Array.isArray(state.regionEvents[region]) ? state.regionEvents[region] : [];
  for (const e of re) if (e && e.startDate && overlaps(from, to, e.startDate, e.endDate || e.startDate) && (!Array.isArray(e.field) || e.field.includes(teamId))) return "event";
  return null;
}

// ------------------------------------------------------------------ money

function minPrize(cfg, scale) {
  const lan = cfg.lan ? 2.5 : 1;
  return round(Math.max(2000, cfg.size * MIN_PER_TEAM * (SIZE_FACTOR[cfg.teamSize] || 1) * lan) * (scale || 1), 500);
}

/**
 * The budget of a tournament, every line explained. ctx: { field: [{ region, followers }], hostRegion,
 * hostFollowers, scale, easy, days, prestige }. Costs are fixed; income has a range (low, exp, high).
 */
function economics(cfg, ctx) {
  const scale = ctx.scale || 1;
  const easy = !!ctx.easy;
  const D = Math.max(1, ctx.days || 1);
  const field = ctx.field || [];
  const N = Math.max(field.length, cfg.size);
  const P = cfg.prize;
  const prod = PRODUCTION[cfg.production];
  const venue = VENUE[cfg.venue];
  const prestige = ctx.prestige || (PRESETS[cfg.preset] || PRESETS.custom).prestige;
  const cut = easy ? EASY.cost : 1;
  const s = (v) => Math.round(v * scale * cut);
  const costs = [];
  costs.push({ key: "prize", amount: P });
  const production = s(prod.setup + prod.day * D);
  costs.push({ key: "production", amount: production, vars: { days: D } });
  const venueCost = cfg.lan ? s(venue.setup + venue.day * D) : 0;
  if (cfg.lan) costs.push({ key: "venue", amount: venueCost, vars: { days: D, seats: venue.cap } });
  const staff = s(D * (STAFF.day + STAFF.perTeamDay * N) * (cfg.lan ? STAFF.lan : 1));
  costs.push({ key: "staff", amount: staff, vars: { days: D, teams: N } });
  let travel = 0;
  if (cfg.lan) {
    const persons = cfg.teamSize + 1;
    const known = field.length ? field : Array.from({ length: N }, () => ({ region: ctx.hostRegion }));
    for (const t of known) travel += persons * ((t.region && t.region === ctx.hostRegion ? TRAVEL.flightHome : TRAVEL.flightAway) + TRAVEL.hotelNight * (D + 1));
    for (let i = known.length; i < N; i++) travel += persons * (TRAVEL.flightAway + TRAVEL.hotelNight * (D + 1));
    travel = s(travel);
    costs.push({ key: "travel", amount: travel, vars: { persons, teams: N } });
  }
  const licence = Math.round((LICENCE.base * scale + LICENCE.share * P) * cut);
  costs.push({ key: "licence", amount: licence });
  const marketing = Math.round((prod.marketing * scale + MARKETING_SHARE * P) * cut);
  costs.push({ key: "marketing", amount: marketing });
  const reserve = Math.round(RESERVE_SHARE * (production + venueCost + staff + travel + marketing));
  costs.push({ key: "reserve", amount: reserve });
  const costTotal = costs.reduce((a, c) => a + c.amount, 0);

  // income: what the event is worth to sponsors, crowds and media
  const fame = field.reduce((a, t) => a + (Number(t.followers) || 0), 0) || N * 20000;
  const avgField = fame / Math.max(1, N);
  const star = clamp(avgField / INCOME_K.starFollowers, 0, 1);
  const hostF = Math.max(0, Number(ctx.hostFollowers) || 0);
  // the host's standing: its followers against the reach a prize pool of this size needs (sponsors pay for the host's name)
  const realPool = P / scale;
  const needed = Math.max(INCOME_K.minReach, realPool * INCOME_K.reachPerDollar);
  const standing = hostF / needed;
  const stand = Math.log2(Math.max(0.01, standing));
  const share = clamp(INCOME_K.shareBase + INCOME_K.shareSlope * stand, INCOME_K.shareMin, INCOME_K.shareMax);
  const fieldMult = clamp(0.88 + 0.1 * Math.log10(1 + avgField / 10000), 0.88, 1.05);
  const boost = easy ? EASY.income : 1;
  const inc = [];
  const line = (key, exp, lo, hi, vars) => inc.push({ key, exp: Math.round(exp * boost), low: Math.round(exp * lo * boost), high: Math.round(exp * hi * boost), vars: vars || {} });
  // a host without the name for its event fills fewer seats and gets less from broadcasters
  const cred = clamp(INCOME_K.credBase + INCOME_K.credSlope * stand, 0.25, 1.15);
  let attendance = 0;
  if (cfg.lan) {
    const fill = clamp((0.2 + 0.5 * star + (prestige - 1) * 0.3) * venue.fill * cred, 0.08, 0.95);
    const crowdDays = Math.min(D, 2) + 0.35 * Math.max(0, D - 2);
    attendance = venue.cap * fill * crowdDays;
    line("tickets", attendance * venue.price * scale, 0.7, 1.2, { fill: Math.round(fill * 100), seats: venue.cap, price: Math.round(venue.price * scale) });
  }
  const viewers = (fame * 0.012 + hostF * 0.02) * prod.reach * (cfg.lan ? 1.15 : 1) * prestige * (VIEW_FACTOR[cfg.teamSize] || 1);
  line("stream", viewers * 8 * D * 0.06 * prod.monet * scale, 0.7, 1.3, { viewers: Math.round(viewers) });
  // media rights: broadcasters pay per day by production, size of the event and its audience
  const rights = prod.rights * D * scale * prestige * clamp(Math.sqrt(realPool / 100000), 0.5, 4) * clamp(viewers / INCOME_K.rightsViewers, 0.3, 1.5) * cred;
  if (rights > 0) line("rights", rights, 0.8, 1.2, { days: D });
  line("merch", (attendance * 4 + viewers * D * 0.03 + hostF * 0.005) * scale, 0.6, 1.3);
  if (cfg.entryFee) inc.push({ key: "entry", exp: cfg.entryFee * N, low: cfg.entryFee * N, high: cfg.entryFee * N, vars: { fee: cfg.entryFee, teams: N } });
  // sponsors underwrite the budget that tickets, media and merch leave open (they count on part of that money),
  // the more the bigger the host's name is for an event of this size, and more for a prestigious event
  const others = inc.reduce((a, l) => a + l.exp, 0) / boost;
  const open = Math.max(INCOME_K.minOpen * (costTotal - reserve), costTotal - reserve - INCOME_K.othersCounted * others) / cut;
  const cover = clamp(share * fieldMult * (1 + (prestige - 1) * INCOME_K.prestigeShare), 0.03, INCOME_K.coverMax);
  const title = cover >= 0.6 && P > 0 ? Math.min(1, (open * cover * SPONSOR_TIERS[0].share) / P) : 0;
  line("sponsors", open * cover * leadFactor(ctx.lead), 0.8, 1.15, { share: Math.round(cover * 100), standing: Math.round(standing * 100) / 100, needed: Math.round(needed), title: Math.round(title * 100) });
  inc.unshift(inc.pop());
  const sum = (k) => inc.reduce((a, l) => a + l[k], 0);
  const fixed = production + venueCost + marketing;
  const deposit = licence + Math.round(DEPOSIT.fixed * fixed) + Math.round(DEPOSIT.prize * P);
  return {
    costs,
    income: inc,
    cost: costTotal,
    incomeLow: sum("low"),
    incomeExp: sum("exp"),
    incomeHigh: sum("high"),
    netLow: sum("low") - costTotal,
    netExp: sum("exp") - costTotal,
    netHigh: sum("high") - costTotal,
    deposit,
    rest: costTotal - deposit,
    escrow: Math.round(DEPOSIT.prize * P),
    fixedPaid: Math.round(DEPOSIT.fixed * fixed),
    viewers: Math.round(viewers),
    attendance: Math.round(attendance),
    star: Math.round(star * 100) / 100,
    minPrize: minPrize(cfg, scale),
  };
}

/** announced less than two weeks ahead: sponsors have no time to plan and offer less */
function leadFactor(lead) {
  return lead == null ? 1 : clamp(lead / 14, 0.6, 1);
}

/** what comes back when a tournament is cancelled `daysLeft` days before its start */
function refundOf(t, daysLeft) {
  const b = t.budget || {};
  if (!b.depositPaid) return 0;
  return Math.round((b.escrow || 0) + (daysLeft >= REFUND_DAYS ? 0.5 * (b.fixedPaid || 0) : 0));
}

/**
 * The real income after the event: the forecast's expected value moved by how it went (finalists' fame, the
 * user's club deep in it at a LAN, a little luck), never outside the forecast range (a bit of slack).
 */
function actualIncome(eco, outcome, rand) {
  const r = rand || (() => 0.5);
  const fin = clamp(outcome.finalStar || 0, 0, 1);
  const home = outcome.ownFinal ? 1 : 0;
  const out = [];
  for (const l of eco.income) {
    if (l.key === "sponsors" || l.key === "entry") continue;
    let f = 0.9 + 0.2 * r();
    if (l.key === "tickets") f *= (0.9 + 0.2 * fin) * (1 + 0.12 * home);
    if (l.key === "stream" || l.key === "rights") f *= (0.85 + 0.3 * fin) * (1 + 0.08 * home);
    if (l.key === "merch") f *= (0.85 + 0.3 * fin) * (1 + 0.15 * home);
    // a flop: empty seats, fewer viewers (below the forecast range)
    const v = outcome.flop ? l.exp * f * 0.65 : clamp(l.exp * f, l.low * 0.9, l.high * 1.1);
    out.push({ key: l.key, amount: Math.round(v) });
  }
  return out;
}

// ------------------------------------------------------------------ prize money

/**
 * The places a format hands out, best first: [[from, to]] for a field of n. Clubs that go out the same way share a
 * band, the way the events engine places them (eventPlacings): e.g. Swiss (16, 3 wins / 3 losses) + 8-team single
 * elimination: 1, 2, 3-4, 5-8, then the Swiss records 2-3 (9-11), 1-3 (12-14), 0-3 (15-16).
 */
function formatBands(cfg, n) {
  const size = Math.max(2, Math.round(Number(n) || cfg.size || 2));
  const st = stagesFor(cfg, size);
  const counts = [];
  for (let k = st.length - 1; k >= 0; k--) {
    const s = st[k];
    const m = s.expect;
    if (k === st.length - 1) {
      // a qualifier: the clubs through share the first band, then the rounds they went out in
      if (s.type === "se" && s.advance) counts.push(s.advance, ...qualifierOut(m, s.advance));
      else if (s.type === "se") counts.push(...seCounts(m, s.third));
      else if (s.type === "de") counts.push(...deCounts(m));
      else if (s.type === "clash") counts.push(Math.floor(m / 2), m - Math.floor(m / 2));
      else if (s.type === "lives") counts.push(...seCounts(m, true));
      else for (let i = 0; i < m; i++) counts.push(1);
      continue;
    }
    const through = st[k + 1].expect;
    if (s.type === "swiss") counts.push(...swissOut(m, s.wins || 3, s.losses || 3));
    else if (s.type === "se") counts.push(...qualifierOut(m, through));
    else counts.push(...groupOut(m, s.groups || 1, s.advance || 1));
  }
  const out = [];
  let at = 0;
  for (const c of counts) {
    if (c <= 0 || at >= size) continue;
    const to = Math.min(size, at + c);
    out.push([at + 1, to]);
    at = to;
  }
  if (at < size) out.push([at + 1, size]);
  return out;
}

/** single elimination for m: 1, 2, the semi losers (3 and 4 with a third place match), the quarter losers ... */
function seCounts(m, third) {
  const out = [1];
  if (m < 2) return out;
  out.push(1);
  let p = 2;
  while (p < m) {
    const next = Math.min(2 * p, m);
    if (p === 2 && third && next - p === 2) out.push(1, 1);
    else out.push(next - p);
    p = next;
  }
  return out;
}

/** double elimination for m: 1, 2, 3, 4, then two lower bracket rounds of each size: 5-6, 7-8, 9-12, 13-16 ... */
function deCounts(m) {
  const out = [];
  let p = 0;
  for (const c of [1, 1, 1, 1]) if (p < m) (out.push(c), (p += c));
  let size = 1;
  while (p < m) {
    size *= 2;
    for (let r = 0; r < 2 && p < m; r++) {
      const c = Math.min(size, m - p);
      out.push(c);
      p += c;
    }
  }
  return out;
}

/** a Swiss stage of m: how many go out with each record, best first (16, 3/3: three 2-3, three 1-3, two 0-3) */
function swissOut(m, wins, losses) {
  let b = new Map([["0:0", m]]);
  for (let guard = 0; guard < 40; guard++) {
    let moved = false;
    const next = new Map();
    const add = (k, c) => c > 0 && next.set(k, (next.get(k) || 0) + c);
    for (const [k, c] of b) {
      const [w, l] = k.split(":").map(Number);
      if (w >= wins || l >= losses) {
        add(k, c);
        continue;
      }
      moved = true;
      add(`${w + 1}:${l}`, Math.ceil(c / 2));
      add(`${w}:${l + 1}`, Math.floor(c / 2));
    }
    b = next;
    if (!moved) break;
  }
  const out = new Array(wins).fill(0);
  for (const [k, c] of b) {
    const [w, l] = k.split(":").map(Number);
    if (l >= losses) out[wins - 1 - w] += c;
  }
  return out.filter((c) => c > 0);
}

/** a knockout qualifier from m down to `through`: the losers of each round, the last round's first */
function qualifierOut(m, through) {
  const out = [];
  let rem = m;
  while (rem > through) {
    const half = Math.max(through, Math.ceil(rem / 2));
    out.push(rem - half);
    rem = half;
  }
  return out.reverse();
}

/** groups of m clubs: the clubs at each place below the ones that go through, one band per place */
function groupOut(m, groups, advance) {
  const g = Math.max(1, groups);
  const sizes = Array.from({ length: g }, (_, i) => Math.floor(m / g) + (i < m % g ? 1 : 0));
  const out = [];
  for (let pos = advance + 1; pos <= Math.max(...sizes); pos++) out.push(sizes.filter((x) => x >= pos).length);
  return out;
}

/**
 * What a stage will look like before it is drawn (the bracket tab shows it): language-free, the window names it.
 *   swiss   rounds of record buckets: [{ buckets: [{ w, l, matches }], through: [{ w, l, n }], out: [{ w, l, n }] }]
 *   tree    single elimination: rounds of matches, each side { seed } or { win: [round, match] }, third place too
 *   de      the upper bracket as a tree, the lower bracket's rounds by size, the grand final
 *   groups  the groups with their size and how many go through
 * @param {{ type: string, expect: number, wins?: number, losses?: number, third?: boolean, reset?: boolean, groupCount?: number, advance?: number }} st
 */
function stagePreview(st) {
  const m = Math.max(2, Number(st.expect) || 2);
  if (st.type === "swiss") {
    const wins = st.wins || 3;
    const losses = st.losses || 3;
    let b = new Map([["0:0", m]]);
    const rounds = [];
    for (let guard = 0; guard < 12; guard++) {
      const live = [...b].filter(([k]) => {
        const [w, l] = k.split(":").map(Number);
        return w < wins && l < losses;
      });
      if (!live.length) break;
      const next = new Map();
      const add = (k, c) => c > 0 && next.set(k, (next.get(k) || 0) + c);
      for (const [k, c] of b) {
        const [w, l] = k.split(":").map(Number);
        if (w >= wins || l >= losses) continue;
        add(`${w + 1}:${l}`, Math.ceil(c / 2));
        add(`${w}:${l + 1}`, Math.floor(c / 2));
      }
      const row = (k, c) => {
        const [w, l] = k.split(":").map(Number);
        return { w, l, n: c };
      };
      const done = [...next].filter(([k]) => {
        const [w, l] = k.split(":").map(Number);
        return w >= wins || l >= losses;
      });
      rounds.push({
        buckets: live
          .map(([k, c]) => Object.assign(row(k, c), { matches: Math.ceil(c / 2) }))
          .sort((x, y) => y.w - x.w || x.l - y.l),
        through: done.map(([k, c]) => row(k, c)).filter((x) => x.w >= wins),
        out: done.map(([k, c]) => row(k, c)).filter((x) => x.l >= losses),
      });
      b = new Map([...next].filter(([k]) => {
        const [w, l] = k.split(":").map(Number);
        return w < wins && l < losses;
      }));
    }
    return { kind: "swiss", rounds };
  }
  if (st.type === "se" || st.type === "de") {
    let size = 2;
    while (size < m) size *= 2;
    const order = seedOrder(size);
    const rounds = [];
    let first = [];
    for (let i = 0; i < size; i += 2) first.push({ a: { seed: order[i] }, b: order[i + 1] <= m ? { seed: order[i + 1] } : { bye: true } });
    rounds.push(first);
    let prev = first.length;
    while (prev > 1) {
      const r = rounds.length - 1;
      const list = [];
      for (let i = 0; i < prev; i += 2) list.push({ a: { win: [r, i] }, b: { win: [r, i + 1] } });
      rounds.push(list);
      prev = list.length;
    }
    const names = rounds.map((r) => roundName(r.length * 2));
    if (st.type === "se") return { kind: "tree", rounds, names, third: !!st.third && m >= 4 };
    // the lower bracket: two rounds for each upper round after the first, then the lower final
    const lower = [];
    let alive = size / 2;
    let fromUpper = size / 4;
    while (alive > 1 || fromUpper >= 1) {
      lower.push({ matches: alive / 2 });
      alive = alive / 2;
      if (fromUpper >= 1) {
        lower.push({ matches: fromUpper, drop: true });
        alive = fromUpper;
        fromUpper = fromUpper / 2;
      }
      if (lower.length > 20) break;
    }
    return { kind: "de", rounds, names, lower: lower.filter((x) => x.matches >= 1), reset: !!st.reset };
  }
  if (st.type === "ladder") {
    // the gauntlet: seeds m and m-1 open, then every winner meets the next seed up
    return { kind: "ladder", matches: Array.from({ length: m - 1 }, (_, i) => ({ a: { seed: m - 1 - i }, b: i ? { win: i - 1 } : { seed: m } })) };
  }
  if (st.type === "lives") return { kind: "lives", n: m, lives: st.lives || 2, rounds: E.livesWaves(m, st.lives || 2) };
  if (st.type === "clash") return { kind: "clash", k: Math.floor(m / 2), points: Math.floor(m / 2) ** 2 };
  const g = Math.max(1, Number(st.groupCount) || 1);
  const sizes = Array.from({ length: g }, (_, i) => Math.floor(m / g) + (i < m % g ? 1 : 0));
  return { kind: "groups", groups: sizes.map((n, i) => ({ letter: String.fromCharCode(65 + i), n })), advance: st.advance || 0, gsl: st.type === "gsl" };
}

/** the classic bracket order: 1 meets the last seed, 1 and 2 only in the final (8: 1 8 4 5 2 7 3 6) */
function seedOrder(size) {
  let list = [1];
  while (list.length < size) {
    const n = list.length * 2;
    list = list.flatMap((x) => [x, n + 1 - x]);
  }
  return list;
}

/** a knockout round by the clubs left in it: final, semi, quarter, r16 ... */
function roundName(left) {
  return left <= 2 ? "final" : left <= 4 ? "semi" : left <= 8 ? "quarter" : left <= 16 ? "r16" : left <= 32 ? "r32" : "r64";
}

const bandsKey = (bands) => bands.map(([a, b]) => `${a}-${b}`).join(",");
const parseBandsKey = (key) =>
  String(key || "")
    .split(",")
    .map((x) => x.split("-").map(Number))
    .filter((x) => x.length === 2 && x.every(Number.isFinite));

/** whole percents that add up to 100 (the rest goes to the first band) */
function toHundred(list) {
  const out = list.map((x) => Math.max(0, Math.round(Number(x) || 0)));
  const sum = out.reduce((a, b) => a + b, 0);
  if (!out.length) return out;
  if (sum <= 0) {
    out[0] = 100;
    return out;
  }
  const scaled = out.map((x) => Math.round((x * 100) / sum));
  scaled[0] += 100 - scaled.reduce((a, b) => a + b, 0);
  return scaled;
}

/** shares of some bands moved to other bands, place by place */
function carryShares(shares, fromBands, toBands, n) {
  const pos = new Array(n + 1).fill(0);
  fromBands.forEach(([a, b], i) => {
    const to = Math.min(b, n);
    if (a > n) return;
    for (let p = a; p <= to; p++) pos[p] += (shares[i] || 0) / (to - a + 1);
  });
  return toBands.map(([a, b]) => {
    let sum = 0;
    for (let p = a; p <= Math.min(b, n); p++) sum += pos[p];
    return sum;
  });
}

/**
 * A preset split on a format's bands. The preset gives a share to whole ranges (9th-16th ...); inside a range the
 * better places get a little more (1.25 down to 0.75 of the even share), so 9-11 gets more than 15-16.
 */
function presetBands(dist, fbands, n) {
  const base = DIST[dist] || DIST.balanced;
  const pos = new Array(n + 1).fill(0);
  for (const b of base) {
    if (b.from > n) continue;
    const to = Math.min(b.to, n);
    const len = to - b.from + 1;
    for (let p = b.from; p <= to; p++) pos[p] = (b.share * (len > 1 ? 1.25 - (0.5 * (p - b.from)) / (len - 1) : 1)) / len;
  }
  const total = pos.reduce((a, b) => a + b, 0) || 1;
  return fbands.map(([from, to]) => {
    let sum = 0;
    for (let p = from; p <= Math.min(to, n); p++) sum += pos[p];
    return { from, to, share: (sum * 100) / total };
  });
}

/** the bands of a split for a field of n (default: the planned field): [{ from, to, share }] (share in percent) */
function bandsOf(cfg, n) {
  // without a format (an old caller): the preset's own ranges
  if (!cfg.format || !cfg.bo) {
    if (cfg.dist === "custom") return CUSTOM_BANDS.map(([from, to], i) => ({ from, to, share: (cfg.custom || [])[i] || 0 })).filter((b) => b.share > 0);
    return (DIST[cfg.dist] || DIST.balanced).map((b) => Object.assign({}, b));
  }
  const size = Math.max(2, Math.round(Number(n) || cfg.size || 2));
  const fb = formatBands(cfg, size);
  if (cfg.dist === "custom") {
    const own = cfg.customKey ? parseBandsKey(cfg.customKey) : CUSTOM_BANDS;
    // a smaller field than planned (declines): the shares move to the bands of the field that plays
    const shares = bandsKey(own) === bandsKey(fb) ? cfg.custom || [] : carryShares(cfg.custom || [], own, fb, size);
    return fb.map(([from, to], i) => ({ from, to, share: Number(shares[i]) || 0 })).filter((b) => b.share > 0);
  }
  return presetBands(cfg.dist, fb, size).filter((b) => b.share > 0);
}

/** the share of every finishing position 1..n (sums to 1); bands past the field fall away, the rest grows */
function positionShares(bands, n) {
  const p = new Array(n + 1).fill(0);
  let total = 0;
  for (const b of bands) {
    if (b.from > n) continue;
    const to = Math.min(b.to, n);
    const each = b.share / (to - b.from + 1);
    for (let i = b.from; i <= to; i++) p[i] += each;
    total += b.share;
  }
  if (total <= 0) {
    p[1] = 1;
    return p;
  }
  return p.map((v) => v / total);
}

/** prize money per club from the placings: clubs sharing a place split the positions they take */
function payouts(placings, pool, bands, n) {
  const shares = positionShares(bands, n);
  const byPlace = new Map();
  for (const p of placings) {
    if (!byPlace.has(p.place)) byPlace.set(p.place, []);
    byPlace.get(p.place).push(p.teamId);
  }
  const out = [];
  for (const [place, ids] of byPlace) {
    let sum = 0;
    for (let i = place; i < place + ids.length && i <= n; i++) sum += shares[i] || 0;
    for (const id of ids) out.push({ teamId: id, place, prize: Math.floor((pool * sum) / ids.length) });
  }
  out.sort((a, b) => a.place - b.place);
  const paid = out.reduce((a, x) => a + x.prize, 0);
  if (out.length && pool - paid > 0) out[0].prize += pool - paid; // rounding to the winner
  return out;
}

/** the prize table for the window: [{ from, to, each }] */
function prizeTable(pool, bands, n) {
  const shares = positionShares(bands, n);
  const out = [];
  for (const b of bands) {
    if (b.from > n) continue;
    const to = Math.min(b.to, n);
    out.push({ from: b.from, to, each: Math.floor(pool * shares[b.from]) });
  }
  return out;
}

// ------------------------------------------------------------------ invitations and sponsors

/**
 * The chance a club says yes. o: { pool, size, lan, teamSize, prestige, rel (-100..100), hostFollowers,
 * rank, crossRegion, busy: "fixture"|"event"|"big"|null, nation, scale }
 */
function acceptChance(o) {
  if (o.own) return 1;
  if (o.busy === "fixture") return 0.03;
  // an open event: teams sign up to play (the money matters less, the chance to compete more)
  let p = o.nation ? 0.85 : o.open ? 0.72 : 0.5;
  if (!o.nation) {
    const norm = (o.lan ? 3000 : 1500) * (SIZE_FACTOR[o.teamSize] || 1) * (o.scale || 1);
    const per = (o.pool || 0) / Math.max(1, o.size || 1);
    p += o.open ? clamp(0.09 * Math.log2(Math.max(1e-6, per / norm)), -0.2, 0.2) : clamp(0.18 * Math.log2(Math.max(1e-6, per / norm)), -0.35, 0.35);
    p += ((o.prestige || 1) - 1) * 0.5;
    p += clamp(Math.log10(Math.max(1, o.hostFollowers || 0) / 50000) * 0.08, -0.1, 0.1);
    if (o.rank != null && o.rank <= 5) p -= 0.12;
    else if (o.rank != null && o.rank <= 10) p -= 0.06;
    if (o.crossRegion) p -= o.lan ? 0.05 : 0.3;
  }
  p += clamp((o.rel || 0) / 250, -0.4, 0.4);
  if (o.busy === "event") p -= 0.55;
  if (o.busy === "big") p -= 0.5;
  return clamp(p, 0.03, 0.97);
}

/** sponsor offers for an expected sponsor total; they arrive between announcement and start */
function sponsorOffers(expected, lead, scale, rand) {
  const r = rand || Math.random;
  const s = scale || 1;
  const count = expected >= 200000 * s ? 4 : expected >= 50000 * s ? 3 : expected >= 10000 * s ? 2 : 1;
  const tiers = SPONSOR_TIERS.slice(0, count);
  const total = tiers.reduce((a, t) => a + t.share, 0);
  const names = shuffled(SPONSOR_NAMES, r);
  const window = Math.max(1, lead - 4);
  return tiers.map((t, i) => ({
    id: `s${i + 1}`,
    name: names[i],
    tier: t.tier,
    amount: Math.max(500 * s, round(expected * (t.share / total) * (0.85 + 0.3 * r()), 500 * s)),
    arrive: 1 + Math.floor((window * (i + r())) / count),
    status: "future",
  }));
}

// ------------------------------------------------------------------ asking a host (someone else pays)

/**
 * Who can host the user's tournament instead of the user: his club (a player career), his coach, sponsors, friendly
 * orgs and creators. A host pays every cost and keeps the income; the user gets the fame, relations and maybe a fee.
 * base: how keen the kind is to begin with; lanOk: does it ever run a LAN; play: does it want the user's team in it.
 */
const HOST_KINDS = {
  club: { base: 0.45, lanOk: true, play: true },
  coach: { base: 0.5, lanOk: false, play: true },
  sponsor: { base: 0.36, lanOk: true, title: true },
  org: { base: 0.3, lanOk: true, title: true },
  creator: { base: 0.42, lanOk: false, play: true },
};
/** made-up brands by size: what one could put into one event (real dollars) and its reach */
const BRAND_SIZE = { small: { cap: 40000, reach: 30000 }, mid: { cap: 250000, reach: 120000 }, big: { cap: 1500000, reach: 450000 } };
/**
 * The model's numbers: cooldown after a "no" (days, by the setting), the setting's push, how long a "no" is
 * remembered and what each costs, open requests at once, the lead a request needs, the answer's delay, how long a
 * counter-offer stands.
 */
const HOST_K = { cooldown: { easy: 14, normal: 30, hard: 45 }, diff: { easy: 0.1, normal: 0, hard: -0.1 }, memoryDays: 120, noCost: 0.12, counterNoCost: 0.05, maxOpen: 2, lead: MIN_LEAD + 5, risk: 0.25, max: 0.9, minCut: 0.35, answerMin: 2, answerMax: 5, counterDays: 5, keep: 30 };
const HOST_BANDS = [0.12, 0.3, 0.55, 0.78];

/** a made-up brand's size, fixed by its name */
function brandSize(name) {
  let h = 0;
  for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return ["small", "mid", "big"][h % 3];
}

/**
 * The brands the user can ask this season: the ones he knows (the game's sponsors, brands that signed for his
 * events), then one small, one mid-size and one big brand of the season. known: [{ name, size? }]
 */
function brandPicks(rand, known) {
  const out = [];
  for (const k of known || []) if (k && k.name && out.length < 4 && !out.some((o) => o.name === k.name)) out.push({ name: k.name, size: BRAND_SIZE[k.size] ? k.size : brandSize(k.name), known: true });
  const pool = shuffled(SPONSOR_NAMES, rand || Math.random);
  for (const size of ["small", "mid", "big"]) {
    if (out.length >= 4 || out.some((o) => o.size === size)) continue;
    const n = pool.find((x) => brandSize(x) === size && !out.some((o) => o.name === x));
    if (n) out.push({ name: n, size, known: false });
  }
  return out;
}

/**
 * What a host could put into one event (career money): a club 12% of its budget, an org 10%, a coach his network
 * (8k plus 1% of the club's budget, at most 30k), a brand by its size, a creator by his followers.
 * o: { budget, followers, size, scale }
 */
function hostCap(kind, o) {
  const s = (o && o.scale) || 1;
  const budget = Math.max(0, Number(o && o.budget) || 0);
  if (kind === "club") return Math.round(Math.max(3000 * s, 0.12 * budget));
  if (kind === "org") return Math.round(Math.max(3000 * s, 0.1 * budget));
  if (kind === "coach") return Math.round(Math.min(30000 * s, 8000 * s + 0.01 * budget));
  if (kind === "sponsor") return Math.round((BRAND_SIZE[o && o.size] || BRAND_SIZE.small).cap * s);
  if (kind === "creator") return Math.round(clamp(0.1 * Math.max(0, Number(o && o.followers) || 0), 5000, 60000) * s);
  return 0;
}

/**
 * The user's name: fame from followers (5k nobody, 50k known, 600k a star) and results (his club's place in the
 * ranking, in a player career also his own level). u: { followers, rankPct (1 = the best club), skill (0..1) }
 */
function reputation(u) {
  const f = Math.max(0, Number(u && u.followers) || 0);
  const fame = clamp(Math.log10(Math.max(100, f) / 5000) / 2.5, 0, 1);
  const rank = u && u.rankPct != null ? clamp(Number(u.rankPct) || 0, 0, 1) : 0.5;
  const results = u && u.skill != null ? 0.5 * rank + 0.5 * clamp(Number(u.skill) || 0, 0, 1) : rank;
  return { fame, results, rep: 0.65 * fame + 0.35 * results };
}

/** how big an event is for a host (0 = a 10k cup, 1 = 100k, 2 = a million, 2.5 = Worlds) */
const eventSize = (cost, scale) => clamp(Math.log10(Math.max(1, cost / (scale || 1)) / 10000), 0, 3);

/** a rough chance as a band: 0 hardly, 1 rather not, 2 open, 3 quite possible, 4 very likely */
const chanceBand = (p) => HOST_BANDS.filter((b) => p >= b).length;

/** what the user's earlier events say: the last hosted one (good or flop) and per host the events done together */
function hostTrack(data, today) {
  const out = { last: null, byHost: {} };
  const rows = []
    .concat((data.list || []).filter((t) => !t.ai && !organized(t) && (t.status === "done" || t.status === "cancelled")).map((t) => ({ date: t.finished || (t.cancelled && t.cancelled.date) || t.endDate, flop: t.status === "cancelled" || !!(t.result && t.result.flop), funder: t.funder ? t.funder.id : null })))
    .concat((data.archive || []).filter((a) => !a.ai && !(a.funder && a.funder.kind === "organizer")).map((a) => ({ date: a.endDate, flop: a.status === "cancelled" || !!(a.result && a.result.flop), funder: a.funder ? a.funder.id : null })))
    .filter((r) => r.date && (!today || daysBetween(r.date, today) <= 365))
    .sort((a, b) => cmpDate(a.date, b.date));
  for (const r of rows) {
    out.last = r.flop ? "flop" : "good";
    if (r.funder) out.byHost[r.funder] = r.flop ? "flop" : "good";
  }
  return out;
}

/** a host's past answers to the user within the memory: nos, refused counter-offers */
function hostHistory(hostId, asks, today) {
  const mine = (asks || []).filter((a) => a.hostId === hostId && a.answered && daysBetween(a.answered, today) <= HOST_K.memoryDays);
  return { nos: mine.filter((a) => a.status === "no").length, refused: mine.filter((a) => a.status === "declined" || a.status === "expired").length };
}

/** can the user ask this host now: { blocked: "pending" | "cooldown" | null, until } */
function hostBlocked(hostId, asks, today, difficulty) {
  const list = (asks || []).filter((a) => a.hostId === hostId);
  if (list.some((a) => a.status === "pending" || a.status === "counter")) return { blocked: "pending", until: null };
  const days = HOST_K.cooldown[difficulty] || HOST_K.cooldown.normal;
  for (const a of list) {
    const wait = a.status === "no" ? days : a.status === "declined" || a.status === "expired" ? Math.round(days / 2) : 0;
    if (wait && a.answered && daysBetween(a.answered, today) < wait) return { blocked: "cooldown", until: addDays(a.answered, wait) };
  }
  return { blocked: null, until: null };
}

/**
 * The chance a host says yes to a config, with its reasons (biggest first). host: { id, kind, name, cap (career
 * money), reach (followers), rel (-100..100), prestige? }. hctx: from hostCtx(). opts: { titled } (their name is in the
 * title). Returns { p, reasons: [{ key, d, vars }], eco, burden, fit }.
 */
function hostChance(host, cfg, hctx, opts) {
  const K = HOST_KINDS[host.kind] || HOST_KINDS.org;
  const scale = hctx.scale || 1;
  const base = hctx.base || {};
  const eco = economics(cfg, Object.assign({}, base, { hostFollowers: Math.max(Number(base.hostFollowers) || 0, Number(host.reach) || 0), scale, easy: !!hctx.easy }));
  const reasons = [];
  const add = (key, d, vars) => {
    if (Math.abs(d) >= 0.005) reasons.push({ key, d: Math.round(d * 100) / 100, vars: vars || null });
    return d;
  };
  let p = K.base;
  // the money: what the income leaves open, plus a bit of risk, against what the host can put in
  const burden = Math.max(HOST_K.risk * eco.cost, eco.cost - 0.85 * eco.incomeExp);
  const fit = (Number(host.cap) || 0) / Math.max(1, burden);
  p += fit >= 1 ? add("budget+", clamp(0.08 * Math.log2(fit), 0, 0.12)) : add("budget-", clamp(0.45 * Math.log2(Math.max(fit, 1e-3)), -0.8, 0));
  // the user's name against the size of the event: a Worlds needs a star, a 1v1 cup nobody
  const rep = reputation(hctx.rep).rep;
  const gap = rep - (0.08 + 0.3 * eventSize(eco.cost, scale));
  p += gap >= 0 ? add("name+", clamp(0.5 * gap, 0, 0.2)) : add("name-", clamp(1.1 * gap, -0.7, 0));
  const rel = Number(host.rel) || 0;
  p += add(rel >= 0 ? "rel+" : "rel-", clamp(rel / 120, -0.45, 0.35));
  // what the kind wants
  if (cfg.lan && !K.lanOk) p += add("lan", -0.35);
  if (host.kind === "coach" && (cfg.teamSize < 3 || cfg.size <= 8)) p += add("small+", 0.08);
  if (K.play && hctx.hasTeam && !cfg.nations) p += cfg.includeOwn ? add("play+", 0.05) : add("play-", -0.15);
  if (host.kind === "sponsor") {
    const needed = Math.max(INCOME_K.minReach, (cfg.prize / scale) * INCOME_K.reachPerDollar);
    const standing = Math.max(0, Number(hctx.rep && hctx.rep.followers) || 0) / needed;
    p += add(standing >= 1 ? "reach+" : "reach-", clamp(0.1 * Math.log2(Math.max(standing, 0.01)), -0.25, 0.15));
  }
  if (host.kind === "org") {
    const prestige = (PRESETS[cfg.preset] || PRESETS.custom).prestige;
    p += add(prestige >= 1 ? "prestige+" : "prestige-", clamp((prestige - 1) * 0.3, -0.06, 0.1));
  }
  if (opts && opts.titled) p += add("title+", 0.12);
  // what happened before: nos, refused offers, events together, the last event
  const hist = hostHistory(host.id, hctx.asks, hctx.today);
  if (hist.nos) p += add("nos", -HOST_K.noCost * Math.min(3, hist.nos));
  if (hist.refused) p += add("refused", -HOST_K.counterNoCost * Math.min(3, hist.refused));
  const track = hctx.track || { byHost: {} };
  const together = track.byHost && track.byHost[host.id];
  if (together) p += together === "good" ? add("together+", 0.1) : add("together-", -0.2);
  else if (track.last) p += track.last === "good" ? add("good", 0.05) : add("flop", -0.08);
  // the season: fresh budgets early, spent ones late; a big event at the same time
  if (hctx.phase != null && hctx.phase < 0.2) p += add("fresh", 0.05);
  else if (hctx.phase != null && hctx.phase > 0.8) p += add("late", -0.1);
  if (hctx.bigClash) p += add("clash", -0.12, { event: hctx.bigClash });
  p += HOST_K.diff[hctx.difficulty] || 0;
  reasons.sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  return { p: clamp(p, 0.02, HOST_K.max), reasons, eco, burden, fit };
}

/** the biggest prize pool (down to the minimum) a host could carry: the budget's limit, or null */
function prizeThatFits(host, cfg, hctx) {
  const min = minPrize(cfg, hctx.scale || 1);
  if (cfg.prize <= min) return null;
  const at = (prize) => hostChance(host, Object.assign({}, cfg, { prize }), hctx).fit >= 1;
  if (!at(min)) return null;
  let lo = min;
  let hi = cfg.prize;
  for (let i = 0; i < 18 && hi - lo > Math.max(500, min * 0.02); i++) {
    const mid = (lo + hi) / 2;
    if (at(mid)) lo = mid;
    else hi = mid;
  }
  const step = lo >= 100000 * (hctx.scale || 1) ? 10000 : lo >= 10000 * (hctx.scale || 1) ? 1000 : 500;
  const out = Math.max(min, Math.floor(lo / step) * step);
  // a counter-offer keeps the event recognisable: never under a third of the asked pool
  return out < cfg.prize && out >= HOST_K.minCut * cfg.prize ? out : null;
}

/**
 * What a host would do instead: online only, a simpler production and a smaller prize pool (what its budget allows),
 * its name in the title, the user's team playing. Returns { changes, cfg, p, reasons } or null (nothing would help).
 */
function hostCounter(host, cfg, hctx, asIs) {
  const K = HOST_KINDS[host.kind] || HOST_KINDS.org;
  const c = JSON.parse(JSON.stringify(cfg));
  const changes = {};
  const first = asIs || hostChance(host, c, hctx);
  if (c.lan && (!K.lanOk || first.fit < 1)) {
    c.lan = false;
    changes.online = true;
  }
  if (hostChance(host, c, hctx).fit < 1 && c.production === "premium") {
    c.production = "pro";
    changes.production = "pro";
  }
  if (hostChance(host, c, hctx).fit < 1) {
    const prize = prizeThatFits(host, c, hctx);
    if (prize != null) {
      c.prize = prize;
      changes.prize = prize;
    }
  }
  if (K.title && (Number(host.rel) || 0) < 25) changes.title = defaultName(c, host.short || host.name, hctx.season);
  if (K.play && hctx.hasTeam && !c.nations && !c.includeOwn) {
    const withOwn = Object.assign({}, c, { includeOwn: true });
    if (!hctx.valid || hctx.valid(withOwn)) {
      c.includeOwn = true;
      changes.play = true;
    }
  }
  if (!Object.keys(changes).length) return null;
  const r = hostChance(host, c, hctx, { titled: !!changes.title });
  if (r.fit < 1) return null; // a host never offers what it cannot pay
  // it is their own proposal: a little more likely than the plain numbers
  return { changes, cfg: c, p: clamp(r.p + 0.05, 0.02, HOST_K.max), reasons: r.reasons };
}

/** the host's answer for a draw r (0..1): yes, a counter-offer, or no; with its reasons */
function hostDecision(host, cfg, hctx, r) {
  const a = hostChance(host, cfg, hctx);
  if (r < a.p) return { answer: "yes", p: a.p, reasons: a.reasons.filter((x) => x.d > 0), eco: a.eco };
  const c = hostCounter(host, cfg, hctx, a);
  if (c && c.p > a.p + 0.05 && r < c.p) return { answer: "counter", p: a.p, pCounter: c.p, changes: c.changes, cfg: c.cfg, reasons: a.reasons.filter((x) => x.d < 0) };
  return { answer: "no", p: a.p, reasons: a.reasons.filter((x) => x.d < 0) };
}

/** the user's fee for lending his name to a sponsor's, org's or creator's event (none from his own club or coach) */
function hostFee(host, rep, cost, scale) {
  if (host.kind === "club" || host.kind === "coach") return 0;
  const k = clamp(rep - 0.3, 0, 0.5) * 0.08;
  const step = 100 * (scale || 1);
  return Math.round((k * cost) / step) * step;
}

/**
 * The context of the host model for one plan: the plan's preview (field, days, clashes), the user's name, the
 * setting, the season and what happened before. who: { rep, difficulty, phase, hasTeam, season }.
 */
function hostCtx(pv, who, data, today, plan) {
  const big = (pv.clash && pv.clash.events ? pv.clash.events : []).find((e) => e.big);
  return {
    base: { field: pv.field, days: pv.days, lead: pv.lead, hostRegion: plan.hostRegion, hostFollowers: plan.hostFollowers },
    scale: plan.scale || 1,
    easy: !!plan.easy,
    rep: (who && who.rep) || {},
    difficulty: (who && who.difficulty) || "normal",
    phase: who && who.phase != null ? who.phase : null,
    hasTeam: !!(who && who.hasTeam),
    season: who && who.season,
    bigClash: big ? big.name : null,
    asks: (data && data.asks) || [],
    track: hostTrack(data || {}, today),
    today,
    valid: (cfg) => !preview(cfg, plan).errors.length,
  };
}

/**
 * What the window shows per host for a plan: a rough chance (a band, never the number), whether a counter-offer is
 * likely and what it would be, the top reasons, the budget, a possible fee, and whether it can be asked now.
 */
function hostOffers(hosts, cfg, hctx) {
  return (hosts || []).map((host) => {
    const block = hostBlocked(host.id, hctx.asks, hctx.today, hctx.difficulty);
    const a = hostChance(host, cfg, hctx);
    const c = a.p < 0.9 ? hostCounter(host, cfg, hctx, a) : null;
    const counter = c && c.p > a.p + 0.05 ? c : null;
    return {
      id: host.id,
      kind: host.kind,
      name: host.name,
      sub: host.sub || null,
      cap: Math.round(host.cap || 0),
      band: chanceBand(a.p),
      counterBand: counter ? chanceBand(counter.p) : null,
      counter: counter ? counter.changes : null,
      reasons: a.reasons.slice(0, 3).map((r) => ({ key: r.key, good: r.d > 0, vars: r.vars })),
      fee: hostFee(host, reputation(hctx.rep).rep, a.eco.cost, hctx.scale),
      cost: a.eco.cost,
      blocked: block.blocked,
      until: block.until,
    };
  });
}

// ------------------------------------------------------------------ texts (mails, news, posts)

const TEXT = {
  check: {
    customSum: L("Die Anteile des Preisgelds müssen zusammen 100 % ergeben.", "The prize shares must add up to 100%."),
    swissSmall: L("Swiss braucht mindestens 8 Teams: K.-o. stattdessen.", "Swiss needs at least 8 teams: knockout instead."),
    openSmall: L("Eine Open-Qualifikation braucht mindestens 32 Teams: Swiss stattdessen.", "An Open qualifier needs at least 32 teams: Swiss instead."),
    leagueBig: L("Jeder gegen jeden geht bis 10 Teams: Gruppen stattdessen.", "Everyone against everyone works up to 10 teams: groups instead."),
    showSize: L("Dieses Format geht nur mit kleinen Feldern (Gauntlet bis 10, Leben bis 16, Regionen-Duell gerade und bis 12): K.-o. stattdessen.", "This format needs a small field (gauntlet up to 10, lives up to 16, clash an even number up to 12): knockout instead."),
    gslSize: L("GSL braucht Gruppen von genau 4 oder 8 Teams: Jeder gegen jeden stattdessen.", "GSL needs groups of exactly 4 or 8 teams: round robin instead."),
    small: L("1v1/2v2: die Spieler pro Team sind die besten des Kaders.", "1v1/2v2: the players per team are the best of the roster."),
    prizeLow: L("Das Preisgeld liegt unter dem Minimum für dieses Feld ({min}).", "The prize pool is below the minimum for this field ({min})."),
    early: L("Der Start muss mindestens {n} Tage in der Zukunft liegen.", "The start must be at least {n} days ahead."),
    late: L("Das Turnier muss vor dem Ende der Saison ({date}) fertig sein.", "The tournament must end before the season ends ({date})."),
    fixtures: L("Dein Team hat in dieser Zeit schon Spiele ({dates}).", "Your team already has matches in that period ({dates})."),
    tours: L("In dieser Zeit läuft schon dein Turnier {name}.", "Your tournament {name} already runs in that period."),
    money: L("Für die Anzahlung von {money} reicht dein Geld nicht.", "You cannot pay the deposit of {money}."),
    field: L("Es gibt nicht genug Teams für dieses Feld.", "There are not enough teams for this field."),
    nations: L("Diese Karriere hat (noch) keine Nationalteams mit genug Spielern.", "This career has no national teams with enough players (yet)."),
    organizedMany: L("Diese Saison sind schon {n} Turniere von Veranstaltern eingetragen.", "{n} organizer events are already on this season's calendar."),
    many: L("Es laufen schon zwei deiner Turniere: erst eines beenden.", "Two of your tournaments are already planned: finish one first."),
    noStart: L("Wähle zuerst einen Starttag.", "Pick a start day first."),
    hostLead: L("Für eine Anfrage muss der Start mindestens {lead} Tage in der Zukunft liegen: die Antwort braucht ein paar Tage.", "For a request the start must be at least {lead} days ahead: the answer takes a few days."),
    hostPending: L("Bei {host} ist schon eine Anfrage offen.", "A request to {host} is already open."),
    hostCooldown: L("{host} hat erst abgesagt: frühestens am {until} wieder fragen.", "{host} just said no: ask again on {until} at the earliest."),
    asksMany: L("Es sind schon zwei Anfragen offen: warte erst ihre Antworten ab.", "Two requests are already open: wait for their answers first."),
    hostGone: L("Diesen Gastgeber gibt es nicht mehr.", "This host is no longer there."),
    hostOff: L("Gastgeber-Anfragen sind ausgeschaltet.", "Host requests are switched off."),
  },
  host: {
    kind: { club: L("Dein Club", "Your club"), coach: L("Dein Coach", "Your coach"), sponsor: L("Sponsor", "Sponsor"), org: L("Befreundete Org", "Friendly org"), creator: L("Creator", "Creator") },
    band: [L("kaum", "hardly"), L("eher nicht", "rather not"), L("offen", "open"), L("gut möglich", "quite possible"), L("sehr wahrscheinlich", "very likely")],
    reason: {
      "budget+": L("Das Budget reicht locker.", "The budget is no problem."),
      "budget-": L("Das sprengt ihr Budget.", "It is beyond their budget."),
      "name+": L("Dein Name trägt ein Turnier dieser Grösse.", "Your name carries an event of this size."),
      "name-": L("Für ein Turnier dieser Grösse ist dein Name noch zu klein.", "Your name is still too small for an event of this size."),
      "rel+": L("Ihr versteht euch gut.", "You get on well."),
      "rel-": L("Die Beziehung ist angespannt.", "The relationship is strained."),
      lan: L("Eine LAN ist eine Nummer zu gross: online wäre ihnen lieber.", "A LAN is a size too big: they would rather go online."),
      "small+": L("Kleine Cups liegen ihm.", "Small cups suit him."),
      "play+": L("Sie wollen dich spielen sehen, und du spielst mit.", "They want to see you play, and you do."),
      "play-": L("Sie wollen, dass dein Team mitspielt.", "They want your team to play in it."),
      "reach+": L("Deine Reichweite passt zur Marke.", "Your reach fits the brand."),
      "reach-": L("Für die Marke ist deine Reichweite zu klein.", "Your reach is too small for the brand."),
      "prestige+": L("Ein Format mit Prestige reizt sie.", "A prestigious format appeals to them."),
      "prestige-": L("Das Format ist ihnen zu klein.", "The format is too small for them."),
      "title+": L("Ihr Name steht im Titel.", "Their name is in the title."),
      nos: L("Sie haben dir erst kürzlich abgesagt.", "They turned you down recently."),
      refused: L("Du hast ihr letztes Angebot ausgeschlagen.", "You turned down their last offer."),
      "together+": L("Euer letztes gemeinsames Turnier lief gut.", "Your last event together went well."),
      "together-": L("Euer letztes gemeinsames Turnier war ein Flop.", "Your last event together was a flop."),
      good: L("Dein letztes Turnier kam gut an.", "Your last tournament went down well."),
      flop: L("Dein letztes Turnier war ein Flop.", "Your last tournament was a flop."),
      fresh: L("Am Anfang der Saison sind die Budgets frisch.", "Budgets are fresh at the start of the season."),
      late: L("Spät in der Saison sind die Budgets fast aufgebraucht.", "Late in the season the budgets are nearly spent."),
      clash: L("Zur gleichen Zeit läuft {event}.", "{event} runs at the same time."),
    },
    counter: {
      online: L("nur online", "online only"),
      production: L("einfachere Produktion", "a simpler production"),
      prize: L("kleineres Preisgeld ({money})", "a smaller prize pool ({money})"),
      title: L("ihr Name im Titel: {name}", "their name in the title: {name}"),
      play: L("dein Team spielt mit", "your team plays in it"),
    },
    askTitle: L("Anfrage an {host}: {name}", "Request to {host}: {name}"),
    askBody: L("Du hast {host} gefragt, ob sie {name} ausrichten: {teams} Teams, {prize} Preisgeld, ab {date}. Die Antwort kommt in ein paar Tagen.", "You asked {host} to host {name}: {teams} teams, a {prize} prize pool, from {date}. The answer comes in a few days."),
    yesTitle: L("{host} richtet {name} aus", "{host} will host {name}"),
    yesBody: L("{host} sagt zu und trägt die Kosten ({cost}); die Einnahmen gehen an sie. {why}\nDas Turnier ist angekündigt, die Einladungen sind raus.{fee}", "{host} says yes and carries the costs ({cost}); the income goes to them. {why}\nThe tournament is announced, the invitations are out.{fee}"),
    fee: L(" Für deinen Namen bekommst du nach dem Turnier {fee}.", " For your name you get {fee} after the event."),
    counterTitle: L("{host}: Gegenangebot für {name}", "{host}: a counter-offer for {name}"),
    counterBody: L("{host} würde es machen, aber: {changes}. {why}\nAnnehmen oder ablehnen unter Wettbewerbe → Turniere (bis {until}).", "{host} would do it, but: {changes}. {why}\nAccept or decline under Competitions → Tournaments (until {until})."),
    noTitle: L("{host} sagt ab: {name}", "{host} says no: {name}"),
    noBody: L("{host} richtet {name} nicht aus. {why}", "{host} will not host {name}. {why}"),
    failTitle: L("{name}: geht so nicht mehr", "{name}: no longer possible"),
    failBody: L("{host} hätte es gemacht, aber das Turnier lässt sich so nicht mehr ankündigen: {error}", "{host} would have done it, but the tournament can no longer be announced like this: {error}"),
    expiredBody: L("Das Angebot von {host} für {name} ist verfallen.", "{host}'s offer for {name} has expired."),
    announceBody: L(
      "{host} richtet dein Turnier aus und trägt die Kosten: {teams} Teams, {prize} Preisgeld, {from} bis {to}. Du zahlst nichts; die Einladungen sind verschickt, die Antworten kommen in den nächsten Tagen.",
      "{host} hosts your tournament and carries the costs: {teams} teams, a {prize} prize pool, {from} to {to}. You pay nothing; the invitations are out, the answers come over the next days."
    ),
    reminderBody: L("Am {date} geht es los. {host} bezahlt den Rest ({rest}). Zusagen bisher: {have} von {want} Teams.", "It starts on {date}. {host} pays the rest ({rest}). Accepted so far: {have} of {want} teams."),
    feePaid: L("Deine Gage von {host}: {fee}.", "Your fee from {host}: {fee}."),
  },
  organizer: {
    announceBody: L(
      "{host} richtet {name} aus und bezahlt alles: {teams} Teams, {prize} Preisgeld, {from} bis {to}. Dein Team ist dabei; für dich gibt es nur das Preisgeld.",
      "{host} runs {name} and pays for everything: {teams} teams, a {prize} prize pool, {from} to {to}. Your team is in; for you there is only the prize money."
    ),
    cancelBody: L("{name} fällt aus. Es kostet dich nichts.", "{name} is off. It costs you nothing."),
    doneBody: L("{champ} gewinnt {name} ({host}). Dein Team wird {place}{prize}.", "{champ} win {name} ({host}). Your team finishes {place}{prize}."),
  },
  announceTitle: L("{name}: angekündigt", "{name}: announced"),
  announceBody: L(
    "Dein Turnier ist angekündigt: {teams} Teams, {prize} Preisgeld, {from} bis {to}. Die Anzahlung von {deposit} ist bezahlt, der Rest ({rest}) ist am ersten Tag fällig. Die Einladungen sind verschickt, die Antworten kommen in den nächsten Tagen.",
    "Your tournament is announced: {teams} teams, {prize} prize pool, {from} to {to}. The deposit of {deposit} is paid, the rest ({rest}) is due on the first day. The invitations are out, the answers come over the next days."
  ),
  answersTitle: L("{name}: Antworten auf deine Einladungen", "{name}: answers to your invitations"),
  answersBody: L("Zugesagt: {yes}. Abgesagt: {no}. Stand: {have} von {want} Teams.", "Accepted: {yes}. Declined: {no}. Now: {have} of {want} teams."),
  none: L("niemand", "nobody"),
  sponsorTitle: L("Sponsoring-Angebot: {sponsor}", "Sponsorship offer: {sponsor}"),
  sponsorBody: L(
    "{sponsor} möchte {tier} von {name} werden und bietet {money}. Annehmen oder ablehnen unter Wettbewerbe → Turniere. Das Angebot gilt bis {until}.",
    "{sponsor} wants to be {tier} of {name} and offers {money}. Accept or decline under Competitions → Tournaments. The offer stands until {until}."
  ),
  tier: { title: L("Titelsponsor", "title sponsor"), main: L("Hauptpartner", "main partner"), partner: L("Partner", "partner"), supplier: L("Ausrüster", "supplier") },
  reminderTitle: L("{name}: in einer Woche geht es los", "{name}: one week to go"),
  reminderBody: L(
    "Am {date} ist die Restzahlung von {rest} fällig (abzüglich Sponsoren und Startgelder: {net}). Zusagen bisher: {have} von {want} Teams.",
    "On {date} the rest of {rest} is due (minus sponsors and entry fees: {net}). Accepted so far: {have} of {want} teams."
  ),
  reminderShort: L("Achtung: im Moment reicht dein Geld dafür nicht.", "Careful: right now you could not pay it."),
  startTitle: L("{name} beginnt", "{name} begins"),
  startBody: L("{teams} Teams sind dabei. Die Restzahlung ist erledigt: {paid}. {own}", "{teams} teams take part. The rest is paid: {paid}. {own}"),
  ownIn: L("Dein Team spielt mit: deine Spiele sind echte Spieltage.", "Your team plays: your matches are real match days."),
  ownSim: L("Dein Team spielt mit; die Spiele werden simuliert ({mode}).", "Your team plays; its matches are simulated ({mode})."),
  ownOut: L("Dein Team spielt nicht mit, du bist nur Gastgeber.", "Your team does not play, you only host."),
  cancelTitle: L("{name}: abgesagt", "{name}: cancelled"),
  cancelBody: {
    user: L("Du hast das Turnier abgesagt. Zurück kommen {refund}.", "You cancelled the tournament. {refund} comes back."),
    field: L("Zu wenige Teams haben zugesagt ({have}), das Turnier fällt aus. Zurück kommen {refund}.", "Too few teams accepted ({have}), the tournament is off. {refund} comes back."),
    money: L("Die Restzahlung von {need} konnte nicht bezahlt werden, das Turnier fällt aus. Zurück kommen {refund}.", "The rest of {need} could not be paid, the tournament is off. {refund} comes back."),
    off: L("Turniere sind ausgeschaltet, das Turnier fällt aus. Zurück kommen {refund}.", "Tournaments are switched off, the tournament is off. {refund} comes back."),
  },
  doneTitle: L("{name}: die Abrechnung", "{name}: the final account"),
  doneBody: L(
    "{champ} gewinnt {name} ({score} im Final). {own}\nKosten {cost}, Einnahmen {income}: {net}. Die ganze Abrechnung unter Wettbewerbe → Turniere.",
    "{champ} win {name} ({score} in the final). {own}\nCosts {cost}, income {income}: {net}. The whole account under Competitions → Tournaments."
  ),
  ownPlace: L("Dein Team wird {place} und bekommt {prize}.", "Your team finishes {place} and gets {prize}."),
  ownWon: L("Dein Team gewinnt das eigene Turnier und holt {prize}!", "Your team wins its own tournament and takes {prize}!"),
  resultTitle: L("{name}: {a} gegen {b}", "{name}: {a} vs {b}"),
  resultBody: L("{stage}: {a} {sa}-{sb} {b} (simuliert).", "{stage}: {a} {sa}-{sb} {b} (simulated)."),
  newsAnnounceHead: L("{host} richtet {name} aus", "{host} to host {name}"),
  newsAnnounceBody: L("{teams} Teams, {prize} Preisgeld, {where}, ab {date}.", "{teams} teams, a {prize} prize pool, {where}, from {date}."),
  newsDoneHead: L("{champ} gewinnt {name}", "{champ} win {name}"),
  newsDoneBody: L("{champ} schlägt {runner} im Final ({score}) und holt {prize}. Gastgeber: {host}.", "{champ} beat {runner} in the final ({score}) and take {prize}. Host: {host}."),
  newsFlopHead: L("Leere Ränge bei {name}", "Empty seats at {name}"),
  newsFlopBody: L("Das Turnier von {host} bleibt hinter den Erwartungen zurück.", "{host}'s tournament falls short of expectations."),
  online: L("online", "online"),
  lanAt: { hall: L("LAN in einer Halle", "LAN in a hall"), arena: L("LAN in einer Arena", "LAN in an arena"), stadium: L("LAN im Stadion", "LAN in a stadium") },
  postAnnounce: L("{host} kündigt {name} an: {teams} Teams, {prize} Preisgeld. Wer ist dabei?", "{host} announce {name}: {teams} teams, {prize} prize pool. Who's in?"),
  postAccept: L("Wir sind bei {name} dabei. Let's go!", "We're in for {name}. Let's go!"),
  postChamp: L("Champions von {name}! Danke an {host} für ein starkes Turnier.", "Champions of {name}! Thanks to {host} for a great event."),
  postChampCircuit: L("Champions von {name}!", "Champions of {name}!"),
  boardTitle: L("Das Board fragt nach", "The board has questions"),
  boardBody: L("Das eigene Turnier hat viel Geld gekostet und wenig gebracht. Das Board beobachtet das genau.", "The club's own tournament cost a lot and brought little. The board is watching closely."),
  aiInviteTitle: L("Einladung: {name}", "Invitation: {name}"),
  aiInviteBody: L(
    "{host} lädt deinen Club zu {name} ein: {teams} Teams, {prize} Preisgeld, {format}, ab {date}, online. Zusagen oder absagen unter Wettbewerbe → Turniere (bis {until}).",
    "{host} invites your club to {name}: {teams} teams, a {prize} prize pool, {format}, from {date}, online. Accept or decline under Competitions → Tournaments (until {until})."
  ),
  aiDoneTitle: L("{name}: Resultat", "{name}: result"),
  qual: {
    name: L("{open} Qualifikation", "{open} Qualifier"),
    title: L("{open}: ihr müsst in die Qualifikation", "{open}: you have to qualify"),
    body: L(
      "Für {open} ({date}) sind die {direct} besten Teams der Region nach RLCS-Punkten gesetzt, dein Team nicht. Die restlichen {slots} Plätze spielt die Open-Qualifikation aus: {teams} Teams, K.-o., Best of {bo}, am {from} und {to}. Wer {slots} Teams übrig lässt, ist im Open; wer vorher verliert, verpasst es.",
      "For {open} ({date}) the region's best {direct} teams by RLCS points are seeded, your team is not. The open qualifier plays out the last {slots} places: {teams} teams, knockout, best of {bo}, on {from} and {to}. The last {slots} teams standing are in the Open; lose before that and you miss it."
    ),
    inTitle: L("Qualifiziert für {open}", "Qualified for {open}"),
    inBody: L("Dein Team hat die Qualifikation überstanden und spielt {open}. Ebenfalls dabei: {others}.", "Your team came through the qualifier and plays {open}. Also through: {others}."),
    outTitle: L("{open} verpasst", "{open} missed"),
    outBody: L("Dein Team ist in der Qualifikation ausgeschieden und spielt {open} nicht. Durch sind: {others}. Mehr RLCS-Punkte in den nächsten Events, und ihr seid gesetzt.", "Your team went out in the qualifier and will not play {open}. Through: {others}. More RLCS points in the next events, and you are seeded."),
    newsHead: L("{open}: die Qualifikanten stehen", "{open}: the qualifiers are set"),
    newsBody: L("Durch die Open-Qualifikation: {others}.", "Through the open qualifier: {others}."),
  },
  // show events of the circuit: drafted rosters, two camps
  show: {
    doneBody: L("{champ} gewinnt {name} ({players}). Dein Team wird {place}{prize}.", "{champ} win {name} ({players}). Your team finishes {place}{prize}."),
    campWon: L("{champ} gewinnt {name} mit {score} gegen {runner}. Dein Club war dabei und bekommt seinen Anteil{prize}.", "{champ} win {name} {score} against {runner}. Your club was part of it and gets its share{prize}."),
    campLost: L("{champ} gewinnt {name} mit {score} gegen {runner}. Dein Club stand auf der anderen Seite{prize}.", "{champ} win {name} {score} against {runner}. Your club was on the other side{prize}."),
    newsBody: L("{players} schlagen {runner} im Final ({score}) und teilen sich {prize}.", "{players} beat {runner} in the final ({score}) and share {prize}."),
    newsCamp: L("{champ} schlägt {runner} mit {score} Punkten. Am Sieg beteiligt: {players}.", "{champ} beat {runner} by {score} points. The winning clubs: {players}."),
  },
  aiDoneBody: L("{champ} gewinnt {name}. Dein Team wird {place}{prize}.", "{champ} win {name}. Your team finishes {place}{prize}."),
};

const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));

// ------------------------------------------------------------------ the tournaments of a career

function newData() {
  return { seq: 0, list: [], archive: [], aiLast: null, notes: [], noteSeq: 0, asks: [], askSeq: 0 };
}

/** who pays a tournament's bills: the user (env.fx), or the host that took it over (its money, never the user's) */
function payerOf(t, fx) {
  if (!t || !t.funder) return { canPay: (a) => fx.canPay(a), pay: (a, note) => fx.pay(a, note) };
  return {
    canPay: () => true,
    pay: (a, note) => {
      if (a && typeof fx.funderPay === "function") fx.funderPay(t.funder, a, note);
      return true;
    },
  };
}

/** an event an organizer pays and runs: the user only put it on his calendar and plays it */
const organized = (t) => !!(t && t.funder && t.funder.kind === "organizer");
/** organizer events a season can have (real RL: a few third-party events next to the RLCS) */
const ORGANIZED_PER_SEASON = 3;
const organizedIn = (data, season) => (data.list || []).filter((t) => organized(t) && t.season === season && t.status !== "cancelled").length + (data.archive || []).filter((a) => a.funder && a.funder.kind === "organizer" && a.season === season && a.status !== "cancelled").length;

const OPEN = new Set(["announced", "running"]);
const byId = (data, id) => (data.list || []).find((t) => t && t.id === id) || null;
const mine = (data) => (data.list || []).filter((t) => !t.ai);

/**
 * What a config means for this career before committing: stages and days, dates, field, budget, checks.
 * ctx: { state, cands, today, calendar, scale, easy, hostFollowers, hostRegion, ownTours }
 */
function preview(cfgIn, ctx) {
  const { cfg, errors, warnings } = normalize(cfgIn);
  const state = ctx.state;
  const cands = cfg.nations ? ctx.nations || [] : ctx.cands || [];
  if (cfg.nations && !cands.length) errors.push("nations");
  const inv = inviteList(cfg, cands, ctx.ownId, ctx.rand);
  if (inv.list.length < Math.min(cfg.size, MIN_FIELD)) errors.push("field");
  const sch = schedule(cfg, cfg.size);
  const start = cfg.startDate || null;
  const end = start ? addDays(start, sch.days - 1) : null;
  const vars = {};
  let clash = { fixtures: [], events: [], tours: [], blocking: false };
  if (!start) errors.push("noStart");
  else {
    if (daysBetween(ctx.today, start) < MIN_LEAD) {
      errors.push("early");
      vars.n = MIN_LEAD;
    }
    const last = seasonEnd(state, ctx.calendar);
    if (cmpDate(end, last) > 0) {
      errors.push("late");
      vars.date = last;
    }
    clash = clashes(state, cfg, start, end, ctx.calendar, ctx.ownTours);
    if (clash.fixtures.length) {
      errors.push("fixtures");
      vars.dates = clash.fixtures.join(", ");
    }
    if (clash.tours.length) {
      errors.push("tours");
      vars.name = clash.tours[0];
    }
  }
  if ((ctx.ownTours || []).length >= 2) errors.push("many");
  const byIdC = new Map(cands.map((c) => [c.id, c]));
  const field = inv.list.map((id) => byIdC.get(id)).filter(Boolean);
  const eco = economics(cfg, { field, hostRegion: ctx.hostRegion, hostFollowers: ctx.hostFollowers, scale: ctx.scale, easy: ctx.easy, days: sch.days, lead: start ? daysBetween(ctx.today, start) : null });
  if (cfg.prize < eco.minPrize) {
    errors.push("prizeLow");
    vars.min = eco.minPrize;
  }
  return { cfg, errors: [...new Set(errors)], warnings, vars, stages: sch.stages, days: sch.days, startDate: start, endDate: end, invites: inv, field, eco, clash, prizes: prizeTable(cfg.prize, bandsOf(cfg, cfg.size), cfg.size), bands: formatBands(cfg, cfg.size), lead: start ? daysBetween(ctx.today, start) : null };
}

/** the default name: "<org> Invitational", "<org> 1v1 Cup" ... */
function defaultName(cfg, host, season) {
  const kind = { ewc: "World Series", worldcup: "Nations Cup", worlds: "Championship", major: "Major", open: "Open", invitational: "Invitational", duel1: "1v1 Cup", duel2: "2v2 Cup", custom: "Cup" }[cfg.preset] || "Cup";
  return `${host || "Org"} ${kind}${season ? " " + season : ""}`.trim();
}

/**
 * Announce: pay the deposit, send the invitations, plan the sponsor offers. Returns { ok, id } or { ok: false, error, vars }.
 * env.fx: { pay(amount, note) -> bool, canPay(amount) -> bool, mail, news, post, remember, say, money, date }
 */
function announce(state, data, cfgIn, ctx, env) {
  const pv = preview(cfgIn, ctx);
  if (pv.errors.length) return { ok: false, error: pv.errors[0], vars: pv.vars, errors: pv.errors };
  const fx = env.fx;
  const cfg = pv.cfg;
  // a host that took it over: its reach sells the event, its money pays it
  const funder = ctx.funder || null;
  const eco = funder && funder.reach > (ctx.hostFollowers || 0) ? economics(cfg, { field: pv.field, hostRegion: ctx.hostRegion, hostFollowers: funder.reach, scale: ctx.scale, easy: ctx.easy, days: pv.days, lead: pv.lead }) : pv.eco;
  const money = payerOf({ funder }, fx);
  if (!money.canPay(eco.deposit)) return { ok: false, error: "money", vars: { money: fx.money(eco.deposit) } };
  const id = `T${++data.seq}`;
  const name = cfg.name || defaultName(cfg, ctx.hostName, state.season);
  if (!money.pay(-eco.deposit, `${name}: deposit`)) {
    data.seq--;
    return { ok: false, error: "money", vars: { money: fx.money(eco.deposit) } };
  }
  const today = state.currentDate;
  const rand = env.rand(`tour:${id}:invites`);
  const t = {
    id,
    name,
    status: "announced",
    created: today,
    season: state.season,
    host: { teamId: ctx.ownId, playerId: ctx.playerId != null ? ctx.playerId : null, name: ctx.hostName, career: ctx.career },
    cfg,
    startDate: pv.startDate,
    endDate: pv.endDate,
    days: pv.days,
    stagesPlan: pv.stages.map((s) => ({ key: s.key, days: s.days })),
    invites: pv.invites.list.map((teamId) => inviteRow(teamId, teamId === ctx.ownId && cfg.includeOwn ? "own" : "first", today, rand, pv.startDate)),
    reserve: pv.invites.reserve.slice(),
    order: pv.invites.list.slice(),
    sponsors: sponsorOffers(eco.income.find((l) => l.key === "sponsors").exp, pv.lead, env.scale, env.rand(`tour:${id}:sponsors`)).map((s) => Object.assign(s, { arriveOn: addDays(today, s.arrive) })),
    budget: { forecast: eco, depositPaid: eco.deposit, escrow: eco.escrow, fixedPaid: eco.fixedPaid, licence: eco.costs.find((c) => c.key === "licence").amount, paid: eco.deposit, received: 0, lines: [] },
    lineups: {},
    event: null,
    result: null,
    log: [],
  };
  if (funder) t.funder = Object.assign({}, funder);
  // the sponsors' last day to answer: three days before the start
  for (const s of t.sponsors) if (cmpDate(s.arriveOn, addDays(t.startDate, -3)) > 0) s.arriveOn = addDays(t.startDate, -3);
  t.budget.lines.push({ date: today, key: "deposit", amount: -eco.deposit });
  data.list.push(t);
  const vars = {
    name,
    teams: cfg.size,
    prize: fx.money(cfg.prize),
    from: fx.date(t.startDate),
    to: fx.date(t.endDate),
    deposit: fx.money(eco.deposit),
    rest: fx.money(eco.rest),
    host: funder && funder.kind === "organizer" ? funder.name : ctx.hostName,
    date: fx.date(t.startDate),
    where: cfg.lan ? fx.say(TEXT.lanAt[cfg.venue]) : fx.say(TEXT.online),
  };
  // a host's yes says it in its own mail
  if (funder && funder.kind === "organizer") fx.mail(fx.say(TEXT.announceTitle, vars), fx.say(TEXT.organizer.announceBody, vars));
  else if (funder && !funder.ask) fx.mail(fx.say(TEXT.announceTitle, vars), fx.say(TEXT.host.announceBody, Object.assign({}, vars, { host: funder.name })));
  else if (!funder) fx.mail(fx.say(TEXT.announceTitle, vars), fx.say(TEXT.announceBody, vars));
  fx.news({ headline: fx.say(TEXT.newsAnnounceHead, vars), body: fx.say(TEXT.newsAnnounceBody, vars), teamId: ctx.ownId });
  fx.post({ media: true, text: TEXT.postAnnounce, vars });
  fx.remember({ type: "tournament:announced", text: funder && funder.kind === "organizer" ? `${ctx.hostName} plays ${name} (run by ${funder.name})` : funder ? `${funder.name} hosts ${ctx.hostName}'s ${name}` : `${ctx.hostName} announces ${name}`, teams: ctx.ownId != null ? [ctx.ownId] : [], data: { id, size: cfg.size, prize: cfg.prize, preset: cfg.preset, start: t.startDate, funder: funder ? funder.id : null } });
  return { ok: true, id, tournament: t };
}

/**
 * An organizer's event on the user's calendar: the organizer pays the prize pool and every cost and keeps the
 * income, the user's team plays it, the user gets the prize money and nothing else (no costs, no income, no
 * fame as a host). At most ORGANIZED_PER_SEASON a season. organizer: its name (empty: the event's name).
 */
function announceOrganized(state, data, cfgIn, ctx, env, organizer) {
  const n = organizedIn(data, state.season);
  if (n >= ORGANIZED_PER_SEASON) return { ok: false, error: "organizedMany", vars: { n } };
  const cfg = Object.assign({}, cfgIn || {}, { includeOwn: true });
  const name = String(organizer || "").trim().slice(0, 40) || String(cfg.name || "").trim() || defaultName(normalize(cfg).cfg, ctx.hostName, state.season);
  const funder = { id: "organizer", kind: "organizer", name, relKey: null, userKey: null, teamId: null, reach: 0, fee: 0, titled: false };
  const r = announce(state, data, cfg, Object.assign({}, ctx, { funder }), env);
  // the organizer finds its own sponsors
  if (r.ok) r.tournament.sponsors = [];
  return r;
}

function inviteRow(teamId, why, today, rand, start) {
  const wait = 1 + Math.floor(rand() * 4);
  let on = addDays(today, wait);
  if (start && cmpDate(on, addDays(start, -2)) > 0) on = addDays(start, -2);
  if (cmpDate(on, today) < 0) on = today;
  return { teamId, why, status: why === "own" ? "accepted" : "pending", sent: today, answerOn: why === "own" ? today : on };
}

/** cancel before the start: part of the deposit back, the invited clubs are not amused */
function cancel(state, data, id, reason, env) {
  const t = byId(data, id);
  if (!t || t.status !== "announced") return { ok: false, error: "closed" };
  const fx = env.fx;
  const daysLeft = daysBetween(state.currentDate, t.startDate);
  const refund = refundOf(t, daysLeft);
  if (refund) {
    payerOf(t, fx).pay(refund, `${t.name}: refund`);
    t.budget.received += refund;
    t.budget.lines.push({ date: state.currentDate, key: "refund", amount: refund });
  }
  t.status = "cancelled";
  t.cancelled = { date: state.currentDate, reason, refund };
  const vars = { name: t.name, refund: fx.money(refund), have: accepted(t).length, need: fx.money(t.cancelNeed || 0) };
  if (organized(t)) fx.mail(fx.say(TEXT.cancelTitle, vars), fx.say(TEXT.organizer.cancelBody, vars));
  else if (!t.ai) {
    fx.mail(fx.say(TEXT.cancelTitle, vars), fx.say(TEXT.cancelBody[reason] || TEXT.cancelBody.user, vars));
    for (const row of t.invites) if (row.status === "accepted" && row.why !== "own") fx.relate(`club:${row.teamId}`, hostKey(t), -1.5, `tournaments: ${t.name} cancelled`);
    fx.fans(hostKey(t), -2, `tournaments: ${t.name} cancelled`);
    // the host that paid for it: the user calling it off hurts more than too few teams
    if (t.funder && t.funder.relKey) fx.relate(t.funder.relKey, t.funder.userKey, reason === "user" ? -8 : -3, `tournaments: ${t.name} cancelled`);
    fx.remember({ type: "tournament:cancelled", text: `${t.name} cancelled (${reason})`, teams: t.host.teamId != null ? [t.host.teamId] : [], data: { id: t.id, reason, refund } });
    fx.remember({ type: "tournament:flop", text: `${t.name}: a flop`, teams: t.host.teamId != null ? [t.host.teamId] : [], data: { id: t.id, reason: "cancelled" } });
  }
  archive(data, t);
  return { ok: true, refund };
}

/** the running cup a club plays in (its name), null when it is in none: the editor closes a club only after it */
function clubBusy(data, teamId) {
  const t = (data.list || []).find((x) => x && x.status === "running" && x.event && (x.event.field || []).includes(teamId));
  return t ? String(t.name || "") : null;
}

/** a club was closed: it is out of every cup that has not started (a reserve club takes its place, see daily) */
function clubGone(state, data, teamId) {
  for (const t of data.list || []) {
    if (!t || t.status !== "announced") continue;
    if (Array.isArray(t.reserve)) t.reserve = t.reserve.filter((id) => id !== teamId);
    for (const row of t.invites || []) if (row.teamId === teamId && (row.status === "accepted" || row.status === "pending")) Object.assign(row, { status: "declined", answered: state.currentDate });
  }
}

/** the host in relations: its club, or the solo player */
const hostKey = (t) => (t.host.teamId != null ? `club:${t.host.teamId}` : t.host.playerId);

const accepted = (t) => t.invites.filter((r) => r.status === "accepted").map((r) => r.teamId);

/**
 * One day of the career: answers to invitations (and replacements), sponsor offers, the reminder.
 * ctx(t) -> { cands, busy(teamId) -> busy kind, rel(teamId) -> -100..100, hostFollowers, hostRegion }
 */
function daily(state, data, env) {
  const fx = env.fx;
  const today = state.currentDate;
  if (typeof env.hostEnv === "function") answerAsks(state, data, env);
  for (const t of data.list.slice()) {
    if (t.status !== "announced") continue;
    if (t.mixed) mixedReseat(state, t, env);
    // an answer or a pick of the user is still open shortly before the deadline: one reminder
    if (t.ai && !t.reminded && daysBetween(today, t.startDate) <= 4) {
      const row = t.invites.find((r) => r.teamId === state.userTeamId && r.userInvite);
      const draft = !!t.mixed && MIX.onClock(t.mixed);
      if (row && (row.status === "pending" || (row.status === "accepted" && draft))) {
        t.reminded = true;
        fx.note({ kind: "waiting", tournament: t.id, name: t.name, draft: row.status === "accepted", until: addDays(t.startDate, -1) });
      }
    }
    const info = env.info(t);
    const yes = [];
    const no = [];
    const deadline = addDays(t.startDate, -2);
    for (const row of t.invites) {
      if (row.status !== "pending" || cmpDate(row.answerOn, today) > 0) continue;
      if (row.userInvite) continue; // the user answers for his own club
      const c = info.cand(row.teamId);
      const chance = acceptChance({
        pool: t.cfg.prize,
        size: t.cfg.size,
        lan: t.cfg.lan,
        teamSize: t.cfg.teamSize,
        prestige: (PRESETS[t.cfg.preset] || PRESETS.custom).prestige,
        rel: info.rel(row.teamId),
        hostFollowers: info.hostFollowers,
        rank: c ? c.rank : null,
        crossRegion: !!(c && c.region && info.hostRegion && c.region !== info.hostRegion),
        busy: info.busy(row.teamId),
        nation: !!t.cfg.nations,
        open: t.cfg.format.type === "open",
        scale: env.scale,
      });
      const r = env.rand(`tour:${t.id}:answer:${row.teamId}`)();
      row.chance = Math.round(chance * 100) / 100;
      row.status = r < chance ? "accepted" : "declined";
      row.answered = today;
      (row.status === "accepted" ? yes : no).push(row.teamId);
      if (row.status === "accepted" && !t.starPosted && c && c.rank != null && c.rank <= 8 && !t.ai) {
        t.starPosted = true;
        fx.post({ teamId: row.teamId, text: TEXT.postAccept, vars: { name: t.name } });
      }
    }
    // replacements for declines while there is time
    let want = t.cfg.size - t.invites.filter((r) => r.status === "accepted" || r.status === "pending").length;
    while (want > 0 && t.reserve.length && cmpDate(today, deadline) < 0) {
      const next = t.reserve.shift();
      if (t.invites.some((r) => r.teamId === next)) continue;
      const row = inviteRow(next, "replacement", today, env.rand(`tour:${t.id}:reserve:${next}`), t.startDate);
      t.invites.push(row);
      t.order.push(next);
      want--;
    }
    if ((yes.length || no.length) && !t.ai) {
      const nm = (ids) => (ids.length ? ids.map((id) => info.name(id)).join(", ") : fx.say(TEXT.none));
      fx.mail(fx.say(TEXT.answersTitle, { name: t.name }), fx.say(TEXT.answersBody, { yes: nm(yes), no: nm(no), have: accepted(t).length, want: t.cfg.size }));
    }
    if (t.ai) continue;
    // sponsors
    for (const s of t.sponsors) {
      if (s.status === "future" && cmpDate(s.arriveOn, today) <= 0) {
        s.until = addDays(today, 5);
        if (cmpDate(s.until, addDays(t.startDate, -1)) > 0) s.until = addDays(t.startDate, -1);
        if (env.sponsorMails === false) s.status = "accepted";
        else {
          s.status = "offered";
          fx.mail(fx.say(TEXT.sponsorTitle, { sponsor: s.name }), fx.say(TEXT.sponsorBody, { sponsor: s.name, tier: fx.say(TEXT.tier[s.tier]), name: t.name, money: fx.money(s.amount), until: fx.date(s.until) }));
          fx.note({ kind: "sponsor", tournament: t.id, sponsor: s.id, name: s.name, amount: s.amount });
        }
      } else if (s.status === "offered" && cmpDate(today, s.until) > 0) s.status = "expired";
    }
    // a week before: the rest payment
    if (!t.reminded && daysBetween(today, t.startDate) <= 7) {
      t.reminded = true;
      const pay = startPayment(t);
      const vars = { name: t.name, date: fx.date(t.startDate), rest: fx.money(t.budget.forecast.rest), net: fx.money(Math.max(0, -pay)), have: accepted(t).length, want: t.cfg.size, host: t.funder ? t.funder.name : "" };
      let body = fx.say(t.funder ? TEXT.host.reminderBody : TEXT.reminderBody, vars);
      if (!t.funder && pay < 0 && !fx.canPay(-pay)) body += " " + fx.say(TEXT.reminderShort);
      fx.mail(fx.say(TEXT.reminderTitle, vars), body);
    }
  }
}

/** sponsors pay their signed money; a half-empty field (under 75% of the planned teams) makes them cut it */
function sponsorsDue(t) {
  const signed = t.sponsors.filter((s) => s.status === "accepted").reduce((a, s) => a + s.amount, 0);
  const ratio = accepted(t).length / Math.max(1, t.cfg.size);
  return Math.round(signed * (ratio < 0.75 ? Math.max(0.5, ratio) : 1));
}

/** what is paid at the start: sponsors and entry fees in, the rest of the costs out (negative = the user pays) */
function startPayment(t) {
  const sponsors = sponsorsDue(t);
  const entry = t.cfg.entryFee ? t.cfg.entryFee * accepted(t).length : 0;
  return sponsors + entry - (t.budget.forecast.rest || 0);
}

/**
 * The start: the field from the answers, the rest paid, the event drawn. Runs from the game's daily event pass
 * so the first matches are played the same day.
 */
function start(state, data, t, env) {
  const fx = env.fx;
  // an event with drafted rosters: the user never answered (someone else plays), an unfinished draft is finished
  if (t.mixed) mixedReady(state, t, env);
  for (const row of t.invites) if (row.status === "pending") Object.assign(row, { status: "late", answered: state.currentDate });
  // a club that was closed since it said yes (the editor), or is gone altogether (the free agent's own team, once he
  // signed with a club), has nobody to play: its first match would break the day
  const open = new Set((state.teams || []).filter((x) => x && !x.rlcClosed).map((x) => x.id));
  const nations = new Set(((state.intl && state.intl.nations) || []).map((n) => n.id));
  for (const row of t.invites) if (row.status === "accepted" && !open.has(row.teamId) && !nations.has(row.teamId)) Object.assign(row, { status: "declined", answered: state.currentDate });
  const field0 = accepted(t);
  if (field0.length < MIN_FIELD) {
    cancel(state, data, t.id, "field", env);
    return false;
  }
  if (!t.ai) {
    const pay = startPayment(t);
    const money = payerOf(t, fx);
    if (pay < 0 && !money.canPay(-pay)) {
      t.cancelNeed = -pay;
      cancel(state, data, t.id, "money", env);
      return false;
    }
    if (pay) money.pay(pay, `${t.name}: ${pay < 0 ? "rest payment" : "sponsors and entry fees"}`);
    const sponsors = sponsorsDue(t);
    const entry = t.cfg.entryFee ? t.cfg.entryFee * field0.length : 0;
    t.budget.lines.push({ date: state.currentDate, key: "rest", amount: -(t.budget.forecast.rest || 0) });
    if (sponsors) t.budget.lines.push({ date: state.currentDate, key: "sponsors", amount: sponsors });
    if (entry) t.budget.lines.push({ date: state.currentDate, key: "entry", amount: entry });
    t.budget.paid += t.budget.forecast.rest || 0;
    t.budget.received += sponsors + entry;
    t.budget.sponsors = sponsors;
    t.budget.entry = entry;
  }
  for (const s of t.sponsors) if (s.status === "offered" || s.status === "future") s.status = "expired";
  const info = env.info(t);
  let field = seedField(t.cfg, field0, info.cands(), t.order, env.rand(`tour:${t.id}:seeding`));
  if (t.camps) field = campField(t, field, info);
  const sch = schedule(Object.assign({}, t.cfg, { days: t.stagesPlan.map((s) => s.days) }), field.length);
  // the field may be smaller than planned: the stages are made for the real field, on the planned days
  const total = t.days;
  let at = 0;
  const stages = sch.stages.map((s, i) => {
    const days = i === sch.stages.length - 1 ? Math.max(1, total - at) : Math.min(s.days, Math.max(1, total - at - (sch.stages.length - 1 - i)));
    const st = { key: s.key, type: s.type, prefix: `${t.id}${s.key.toUpperCase()}`, groups: s.groups, advance: s.advance, wins: s.wins, losses: s.losses, lives: s.lives, third: s.third, reset: s.reset, bo: s.bo, from: at, to: at + days - 1 };
    at += days;
    return st;
  });
  t.lineups = {};
  if (t.mixed) t.lineups = MIX.lineups(t.mixed);
  else if (t.cfg.teamSize < 3 || t.cfg.nations) for (const id of field) t.lineups[id] = info.lineup(id);
  t.internal = !!env.internal(t);
  t.event = { id: t.id, name: t.name, startDate: t.startDate, endDate: t.endDate, stage: "live", field, stages, stageIndex: 0, slots: [], placings: [] };
  t.status = "running";
  t.started = state.currentDate;
  if (!t.ai) {
    const ownIn = field.includes(t.host.teamId);
    const own = !ownIn ? fx.say(TEXT.ownOut) : t.internal ? fx.say(TEXT.ownSim, { mode: `${t.cfg.teamSize}v${t.cfg.teamSize}` }) : fx.say(TEXT.ownIn);
    fx.mail(fx.say(TEXT.startTitle, { name: t.name }), fx.say(TEXT.startBody, { teams: field.length, paid: fx.money(t.budget.forecast.rest || 0), own }));
    // hosting and playing at once weighs a little on the head
    if (ownIn) fx.hostLoad(t.cfg.lan ? (t.cfg.production === "premium" ? 2.5 : 2) : 1);
  }
  return true;
}

// ------------------------------------------------------------------ drafted rosters (mixed.js) and two camps

/** the invitations of an event with drafted rosters are its teams' carriers; the user's own row keeps its answer */
function syncMixed(state, t, own) {
  const today = state.currentDate;
  const mine = own || t.invites.find((r) => r.teamId === state.userTeamId) || null;
  t.order = MIX.order(t.mixed);
  t.invites = t.order.map((teamId) => (teamId === state.userTeamId && mine ? mine : { teamId, why: "drafted", status: "accepted", sent: today, answerOn: today, answered: today }));
}
/** the user is out of an event with drafted rosters (declined, no answer): somebody else gets his place */
function mixedWithoutUser(state, t, env) {
  if (!MIX.withoutUser(state, t.mixed, { cands: candidates(state, 1) }, env.rand(`tour:${t.id}:draft:sub`))) return false;
  syncMixed(state, t);
  return true;
}
/**
 * The user changed clubs since the event was announced: his drafted team goes with him, and his new club carries no
 * other team. Without a club (or, as manager, without the player) he is out of it.
 */
function mixedReseat(state, t, env) {
  const m = t.mixed;
  const at = m.me ? m.teams[m.me.team] : null;
  const mineNow = m.teams.find((x) => x.carrier === state.userTeamId) || null;
  // a captain's team is known, a drafted one too; nobody's team at the user's club is wrong as well
  if ((at || null) === mineNow) return;
  const cands = candidates(state, 1);
  const row = t.invites.find((r) => r.userInvite) || null;
  const club = cands.some((c) => c.id === state.userTeamId);
  const star = m.me ? playerOf(state, m.me.id) : null;
  if (m.me && state.mode !== "player" && star && star.teamId !== state.userTeamId) m.me = null; // a manager at another club
  if (m.me && !club) {
    mixedWithoutUser(state, t, env);
    return;
  }
  if (!m.me && m.draft && !m.draft.done) MIX.runDraft(state, m, env.rand(`tour:${t.id}:draft:moved`), false);
  MIX.settleCarriers(state, m, { cands });
  if (row) row.teamId = state.userTeamId;
  syncMixed(state, t, m.me ? row : null);
}
function mixedReady(state, t, env) {
  mixedReseat(state, t, env);
  const row = t.invites.find((r) => r.teamId === state.userTeamId);
  if (row && row.status === "pending") mixedWithoutUser(state, t, env);
  if (t.mixed.draft && !t.mixed.draft.done) {
    MIX.runDraft(state, t.mixed, env.rand(`tour:${t.id}:draft:late`), false);
    syncMixed(state, t);
  }
}
/** the user's pick in a draft; the other captains go on until his next turn */
function draftPick(state, data, id, playerId, env) {
  const t = byId(data, id);
  if (!t || !t.mixed || t.status !== "announced") return { ok: false, error: "closed" };
  const row = t.invites.find((r) => r.teamId === state.userTeamId);
  if (!row || row.status !== "accepted") return { ok: false, error: "closed" };
  const r = MIX.pick(state, t.mixed, playerId, env.rand(`tour:${t.id}:draft:${t.mixed.draft ? t.mixed.draft.at : 0}`));
  if (r.ok) syncMixed(state, t);
  return r;
}

/** a clash's field: camp A's clubs, then camp B's, the same number of each (each in seed order) */
function campField(t, field, info) {
  const regionOf = (id) => (info.cand(id) || {}).region;
  const sides = t.camps.map((c) => field.filter((id) => regionOf(id) === c.key));
  const k = Math.min(...sides.map((x) => x.length));
  return sides.flatMap((x) => x.slice(0, k));
}
/** the next reserve club; in a clash one of the same camp as the club it replaces */
function nextReserve(state, t, goneId) {
  if (t.camps && goneId != null) {
    const region = (id) => (teamOf(state, id) || {}).region;
    const i = t.reserve.findIndex((id) => region(id) === region(goneId));
    return i < 0 ? null : t.reserve.splice(i, 1)[0];
  }
  return t.reserve.shift();
}

/**
 * The game's daily event pass: start what is due, play on, finish. Returns the tournaments finished now.
 * env: { fx, rand, info(t), internal(t), simulate(t, s), mark(t, s), scale }
 */
function progress(state, data, env) {
  const done = [];
  const today = state.currentDate;
  for (const t of data.list.slice()) {
    if (t.status === "announced" && cmpDate(today, t.startDate) >= 0) {
      if (!start(state, data, t, env)) continue;
    }
    if (t.status !== "running" || !t.event) continue;
    const res = E.runStages(state, t.event, {
      internal: () => !!t.internal,
      simulate: (ev, s) => env.simulate(t, s),
      mark: (ev, s) => env.mark(t, s),
    });
    if (!t.ai && t.internal) {
      for (const s of res.results) if (s.teamA === t.host.teamId || s.teamB === t.host.teamId) resultMail(t, s, env);
    }
    if (res.finished) {
      finish(state, data, t, env);
      done.push(t);
    }
  }
  return done;
}

function resultMail(t, s, env) {
  const fx = env.fx;
  const info = env.info(t);
  const vars = { name: t.name, a: info.name(s.teamA), b: info.name(s.teamB), sa: (s.score || [0, 0])[0], sb: (s.score || [0, 0])[1], stage: fx.stage(s.stage) };
  fx.mail(fx.say(TEXT.resultTitle, vars), fx.say(TEXT.resultBody, vars));
}

function finalOf(ev) {
  const last = ev.stages[ev.stages.length - 1];
  const slots = ev.slots.filter((s) => s.stageKey === last.key);
  if (last.type === "clash") return { score: E.clashTable(slots, last.seeds).points }; // the camps' points
  if (last.type === "lives") return slots[slots.length - 1] || null;
  const reset = slots.find((s) => s.resetOf && !s.skipped);
  return reset || slots.find((s) => s.stage === "final" && !s.resetOf) || null;
}

/**
 * The played qualifier of an RLCS Open (World plus asks for it through the service): an "ai" tournament of the
 * region's clubs outside the seeded places, the user's club in it, a knockout until `through` are left. Its matches
 * are the career's own fixtures, played like any other. q: { key, open (the Open's name), openDate, teams (ids, seed
 * order), through, startDate, endDate, bestOf, name }. Returns the tournament, or null (too few teams).
 */
function openQualifier(state, data, q) {
  const ids = (q.teams || []).filter((x, i, a) => x != null && a.indexOf(x) === i);
  if (ids.length < MIN_FIELD || !(q.through >= 1) || ids.length <= q.through) return null;
  const today = state.currentDate;
  const days = Math.max(1, daysBetween(q.startDate, q.endDate) + 1);
  const { cfg } = normalize({ preset: "custom", teamSize: 3, size: ids.length, format: { type: "qualifier", through: q.through }, bo: { qualifier: q.bestOf || 5 }, lan: false, production: "basic", prize: 0, dist: "top", days: [days], name: q.name, invite: { mode: "pick", picks: ids } });
  const t = {
    id: `T${++data.seq}`,
    ai: true,
    openQual: { key: q.key, open: q.open, openDate: q.openDate || null, through: q.through },
    name: q.name,
    status: "announced",
    created: today,
    season: state.season,
    host: { teamId: null, name: "RLCS", career: "ai" },
    cfg,
    startDate: q.startDate,
    endDate: q.endDate,
    days,
    stagesPlan: [{ key: "q", days }],
    invites: ids.map((teamId) => ({ teamId, why: "qualifier", status: "accepted", sent: today, answerOn: today, answered: today })),
    reserve: [],
    order: ids.slice(),
    sponsors: [],
    budget: { forecast: { rest: 0, cost: 0, income: [] }, lines: [], paid: 0, received: 0 },
    lineups: {},
    event: null,
    result: null,
  };
  data.list.push(t);
  return t;
}

/** a qualifier's end: the clubs still standing are through (their result for World plus), a mail, the news */
function finishQualifier(state, data, t, env) {
  const fx = env.fx;
  const info = env.info(t);
  const ev = t.event;
  const through = (ev.placings || []).filter((p) => p && p.place === 1).map((p) => p.teamId);
  const own = state.userTeamId;
  t.result = { champion: null, runnerUp: null, score: "", placings: (ev.placings || []).map((p) => ({ teamId: p.teamId, place: p.place, prize: 0 })), own: null, through };
  data.openQuals = data.openQuals && typeof data.openQuals === "object" ? data.openQuals : {};
  data.openQuals[t.openQual.key] = { through, date: state.currentDate, tournament: t.id };
  const names = (ids) => ids.map((id) => info.name(id)).join(", ");
  const vars = { open: t.openQual.open, others: names(through.filter((id) => id !== own)) || "-" };
  if ((ev.field || []).includes(own)) {
    const inn = through.includes(own);
    fx.mail(fx.say(inn ? TEXT.qual.inTitle : TEXT.qual.outTitle, vars), fx.say(inn ? TEXT.qual.inBody : TEXT.qual.outBody, vars));
  }
  if (through.length) fx.news({ headline: fx.say(TEXT.qual.newsHead, vars), body: fx.say(TEXT.qual.newsBody, Object.assign({}, vars, { others: names(through) })), teamId: through.includes(own) ? own : null });
  archive(data, t);
}

/** the Midweek Series: points of a night by place (1st 10, 2nd 7, semis 5, quarters 3, everybody else who came 1) */
const pointsFor = (place) => (place === 1 ? 10 : place === 2 ? 7 : place <= 4 ? 5 : place <= 8 ? 3 : 1);

/** the end: placings, prize money, the real income, the money sheet and what it does to the career */
function finish(state, data, t, env) {
  const fx = env.fx;
  const info = env.info(t);
  const ev = t.event;
  ev.stage = "done";
  t.status = "done";
  t.finished = state.currentDate;
  if (t.openQual) return finishQualifier(state, data, t, env);
  const n = ev.field.length;
  const pays = payouts(ev.placings, t.cfg.prize, bandsOf(t.cfg, n), n);
  // the user's club: the host of his own tournament; in another organizer's (the circuit, a club's cup) his club as a guest
  const own = t.ai ? state.userTeamId : t.host.teamId;
  for (const p of pays) if (p.prize) fx.prize(p.teamId, p.prize, t, p.place, t.ai ? t.host.teamId : null);
  const fin = finalOf(ev);
  const champ = ev.placings[0] ? ev.placings[0].teamId : null;
  const runner = ev.placings[1] ? ev.placings[1].teamId : null;
  const score = fin && fin.score ? `${Math.max(...fin.score)}-${Math.min(...fin.score)}` : "";
  const mineP = pays.find((p) => p.teamId === own) || null;
  t.result = { champion: champ, runnerUp: runner, score, placings: pays, own: mineP };
  if (t.mixed || t.camps) return finishShow(state, data, t, env, { pays, champ, runner, score, n });
  const vars = { name: t.name, champ: info.name(champ), runner: info.name(runner), score, prize: fx.money((pays[0] || {}).prize || 0), host: t.funder ? t.funder.name : t.host.name };
  // the final placings for every kind of event (hosted, an organizer's, a club's): the titles plugin gives the
  // champion, the finalist and, at a big event, the semi-finalists a title of the event
  if (champ != null) {
    const places = ev.placings.slice(0, 4).map((p) => (p ? p.teamId : null));
    fx.remember({ type: "tournament:placings", text: `${t.name}: won by ${info.name(champ)}${runner != null ? `, ${info.name(runner)} second` : ""}`, teams: places.filter((x) => x != null), data: { id: t.id, name: t.name, preset: t.cfg.preset || "custom", prestige: (t.circuit && t.circuit.prestige) || (PRESETS[t.cfg.preset] || PRESETS.custom).prestige, size: n, lan: !!t.cfg.lan, places, circuit: t.circuit ? t.circuit.series : null } });
  }
  if (organized(t)) {
    if (mineP) fx.mail(fx.say(TEXT.aiDoneTitle, vars), fx.say(TEXT.organizer.doneBody, Object.assign({}, vars, { place: fx.ordinal(mineP.place), prize: mineP.prize ? ` (${fx.money(mineP.prize)})` : "" })));
    if (champ != null) fx.news({ headline: fx.say(TEXT.newsDoneHead, vars), body: fx.say(TEXT.newsDoneBody, vars), teamId: champ < 90000 ? champ : own });
    fx.remember({ type: "tournament:played", text: `${t.host.name} played ${t.name} (${t.funder.name}): ${mineP ? "place " + mineP.place : "out"}`, teams: [own, champ].filter((x) => x != null), data: { id: t.id, name: t.name, prize: t.cfg.prize, own: mineP ? mineP.place : null, champion: champ, organizer: t.funder.name } });
    t.budget.ownPrize = mineP ? mineP.prize : 0;
    archive(data, t);
    return;
  }
  if (t.ai) {
    if (mineP) fx.mail(fx.say(TEXT.aiDoneTitle, vars), fx.say(TEXT.aiDoneBody, Object.assign({}, vars, { place: fx.ordinal(mineP.place), prize: mineP.prize ? ` (${fx.money(mineP.prize)})` : "" })));
    if (t.circuit) {
      // the season circuit: the next stage reads the places (Club Open -> Kick-Off and Club League -> Club Finale),
      // and the world hears who won
      const c = data.circuit;
      if (c && c.year === t.circuit.year && t.circuit.points) {
        // a night of the Midweek Series: points for the season's table
        c.points = c.points || {};
        for (const p of ev.placings) c.points[p.teamId] = (c.points[p.teamId] || 0) + pointsFor(p.place);
        c.nights = (c.nights || 0) + 1;
      }
      if (c && c.year === t.circuit.year) (c.results = c.results || {})[t.circuit.series] = ev.placings.map((p) => (p ? p.teamId : null)).filter((x) => x != null);
      if (champ != null) fx.news({ headline: fx.say(TEXT.newsDoneHead, vars), body: fx.say(TEXT.newsDoneBody, vars), teamId: champ < 90000 ? champ : null });
      if (champ != null && (t.circuit.tier === "rlcs" || t.circuit.tier === "intl")) fx.post({ teamId: champ, runnerId: runner, text: TEXT.postChampCircuit, vars });
    }
    if (mineP && t.host.teamId != null) fx.relate(`club:${t.host.teamId}`, `club:${state.userTeamId}`, 1, `tournaments: played ${t.name}`);
    archive(data, t);
    return;
  }
  // the real income
  const eco = t.budget.forecast;
  const followersOf = (id) => (info.cand(id) || {}).followers || 0;
  const finalStar = clamp((followersOf(champ) + followersOf(runner)) / 400000, 0, 1);
  const fieldOk = clamp(n / Math.max(1, t.cfg.size), 0, 1);
  const flopFirst = fieldOk < 0.75;
  const act = actualIncome(eco, { finalStar, ownFinal: own != null && (champ === own || runner === own) && t.cfg.lan, flop: flopFirst }, env.rand(`tour:${t.id}:income`));
  const late = act.reduce((a, l) => a + l.amount, 0);
  if (late) payerOf(t, fx).pay(late, `${t.name}: tickets, stream and merch`);
  for (const l of act) if (l.amount) t.budget.lines.push({ date: state.currentDate, key: l.key, amount: l.amount });
  t.budget.received += late;
  t.budget.actual = act;
  const cost = eco.cost;
  const income = (t.budget.sponsors || 0) + (t.budget.entry || 0) + late;
  const net = income - cost;
  t.budget.net = net;
  t.budget.ownPrize = mineP ? mineP.prize : 0;
  // how it went: a full field, the money against the forecast, the production
  const moneyScore = clamp(income / Math.max(1, eco.incomeExp), 0, 1.2) / 1.2;
  const orgScore = 0.4 * fieldOk + 0.3 * moneyScore + 0.3 * PRODUCTION[t.cfg.production].score;
  const flop = flopFirst || orgScore < 0.45;
  t.result.orgScore = Math.round(orgScore * 100) / 100;
  t.result.flop = flop;
  const prestige = (PRESETS[t.cfg.preset] || PRESETS.custom).prestige;
  const sizeMult = (Math.log2(Math.max(2, n)) / 4) * (t.cfg.lan ? 1.5 : 1);
  // someone else's money (and maybe its name in the title) leaves the user a bit less of the fame
  const shareOfFame = t.funder ? (t.funder.titled ? 0.6 : 0.8) : 1;
  fx.hostFame(orgScore * prestige * sizeMult * shareOfFame, flop);
  let feeText = "";
  if (t.funder) {
    const f = t.funder;
    if (f.relKey) fx.relate(f.relKey, f.userKey, flop ? -6 : 3 + (net >= 0 ? 2 : 0), `tournaments: ${flop ? "a flop" : "a good event"} together (${t.name})`);
    // the fee is the user's own money; a flop pays none
    if (f.fee && !flop) {
      fx.pay(f.fee, `${t.name}: fee from ${f.name}`);
      t.budget.fee = f.fee;
      feeText = "\n" + fx.say(TEXT.host.feePaid, { host: f.name, fee: fx.money(f.fee) });
    }
  }
  for (const row of t.invites) {
    if (row.status !== "accepted" || row.why === "own" || !ev.field.includes(row.teamId)) continue;
    const good = flop ? -1 : 1 + (t.cfg.lan && t.cfg.production !== "basic" ? 0.5 : 0) + 0.5;
    fx.relate(`club:${row.teamId}`, hostKey(t), good, `tournaments: ${flop ? "a poor" : "a good"} event (${t.name})`);
  }
  fx.fans(hostKey(t), flop ? -2.5 : 1.5, `tournaments: ${t.name}`);
  const ownText = mineP ? (mineP.place === 1 ? fx.say(TEXT.ownWon, { prize: fx.money(mineP.prize) }) : fx.say(TEXT.ownPlace, { place: fx.ordinal(mineP.place), prize: fx.money(mineP.prize) })) : "";
  fx.mail(fx.say(TEXT.doneTitle, vars), fx.say(TEXT.doneBody, Object.assign({}, vars, { own: ownText, cost: fx.money(cost), income: fx.money(income), net: (net >= 0 ? "+" : "−") + fx.money(Math.abs(net)) })) + feeText);
  if (champ != null) fx.news({ headline: fx.say(TEXT.newsDoneHead, vars), body: fx.say(TEXT.newsDoneBody, vars), teamId: champ < 90000 ? champ : own });
  if (flop) fx.news({ headline: fx.say(TEXT.newsFlopHead, vars), body: fx.say(TEXT.newsFlopBody, vars), teamId: own });
  if (champ != null) fx.post({ teamId: champ, runnerId: runner, text: TEXT.postChamp, vars });
  fx.remember({ type: "tournament:hosted", text: `${t.host.name} hosted ${t.name}: won by ${info.name(champ)}`, teams: [own, champ].filter((x) => x != null), data: { id: t.id, name: t.name, size: n, prize: t.cfg.prize, net, champion: champ, own: mineP ? mineP.place : null, flop, funder: t.funder ? t.funder.id : null } });
  if (mineP && mineP.place === 1) {
    fx.remember({ type: "tournament:won-own", text: `${t.host.name} won its own ${t.name}`, teams: [own], data: { id: t.id, prize: mineP.prize } });
    fx.wonOwn(t);
  }
  if (flop) {
    fx.remember({ type: "tournament:flop", text: `${t.name}: a flop`, teams: own != null ? [own] : [], data: { id: t.id, orgScore: t.result.orgScore, net } });
    if (!t.funder && net < -0.25 * Math.max(1, info.budget()) && info.manager) {
      fx.board(1);
      fx.mail(fx.say(TEXT.boardTitle), fx.say(TEXT.boardBody));
    }
  }
  archive(data, t);
}

/**
 * The end of a show event of the circuit (drafted rosters, or two camps): the players are what counts, not the clubs
 * that carried them. Titles, memory and posts go to the players of the winning side.
 */
function finishShow(state, data, t, env, r) {
  const fx = env.fx;
  const info = env.info(t);
  const own = state.userTeamId;
  const m = t.mixed || null;
  const mineP = r.pays.find((p) => p.teamId === own && (!m || m.me)) || null;
  t.result.own = mineP;
  const winners = r.pays.filter((p) => p.place === 1).map((p) => p.teamId);
  const names = (id) => {
    const x = m && MIX.teamOf(t, id);
    return x ? x.players.map((pid) => (playerOf(state, pid) || { name: "?" }).name).join(", ") : info.name(id);
  };
  const share = m && mineP ? Math.floor(mineP.prize / Math.max(1, m.size)) : mineP ? mineP.prize : 0;
  const lineupOfChamp = m ? names(r.champ) : winners.map((id) => info.name(id)).join(", ");
  const vars = { name: t.name, champ: info.name(r.champ), runner: info.name(r.runner), score: r.score, players: lineupOfChamp, prize: fx.money(m ? (r.pays[0] || {}).prize || 0 : t.cfg.prize), host: t.host.name };
  if (t.camps) {
    const side = t.camps.findIndex((c) => c.key === (info.cand(r.champ) || {}).region);
    Object.assign(vars, { champ: t.camps[side < 0 ? 0 : side].label, runner: t.camps[side === 0 ? 1 : 0].label });
    t.result.camp = side;
  }
  const line = m ? m.teams.filter((x) => winners.includes(x.carrier)).flatMap((x) => x.players) : [];
  const places = t.camps ? [r.champ] : t.event.placings.slice(0, 4).map((p) => (p ? p.teamId : null));
  fx.remember({
    type: "tournament:placings",
    text: `${t.name}: won by ${vars.champ}`,
    players: line,
    teams: m ? [] : winners,
    data: { id: t.id, name: t.name, preset: t.cfg.preset || "custom", prestige: (t.circuit && t.circuit.prestige) || 1, size: r.n, lan: !!t.cfg.lan, places, champions: t.camps ? winners : null, lineups: m ? MIX.lineups(m) : null, circuit: t.circuit ? t.circuit.series : null },
  });
  if (mineP) {
    const prize = share ? ` (${fx.money(share)})` : "";
    fx.mail(fx.say(TEXT.aiDoneTitle, vars), fx.say(t.camps ? (mineP.place === 1 ? TEXT.show.campWon : TEXT.show.campLost) : m.size === 2 ? TEXT.aiDoneBody : TEXT.show.doneBody, Object.assign({}, vars, { place: fx.ordinal(mineP.place), prize })));
  }
  if (r.champ != null) {
    fx.news({ headline: fx.say(TEXT.newsDoneHead, vars), body: fx.say(t.camps ? TEXT.show.newsCamp : TEXT.show.newsBody, vars), teamId: null });
    const author = m ? (MIX.teamOf(t, r.champ) || { players: [] }).players.find((id) => id !== state.userPlayerId) : null;
    fx.post({ teamId: r.champ, authorId: author, text: TEXT.postChampCircuit, vars });
  }
  archive(data, t);
}

/** finished and cancelled tournaments: the last ones keep their brackets, older ones a short line */
function archive(data, t) {
  const KEEP_FULL = 3;
  const closed = data.list.filter((x) => x.status === "done" || x.status === "cancelled");
  if (closed.length <= KEEP_FULL) return;
  const old = closed.slice(0, closed.length - KEEP_FULL);
  for (const x of old) {
    data.list.splice(data.list.indexOf(x), 1);
    data.archive.push(summaryOf(x));
  }
  trimArchive(data);
}

/**
 * The archive's size: a season has up to 33 circuit events. The oldest ones the user had no part in go first; what he
 * hosted or played stays much longer (My career reads his titles from here), his wins longest.
 */
const ARCHIVE_MAX = 60;
const ARCHIVE_OWN_MAX = 200;
function trimArchive(data) {
  const place = (x) => (x.result && x.result.own ? x.result.own.place : null);
  const drop = (test, max) => {
    let over = data.archive.filter(test).length - max;
    if (over > 0) data.archive = data.archive.filter((x) => !(over > 0 && test(x) && over--));
  };
  drop((x) => x.ai && place(x) == null, ARCHIVE_MAX);
  drop((x) => !(x.ai && place(x) == null) && place(x) !== 1, ARCHIVE_OWN_MAX);
  drop((x) => place(x) === 1, ARCHIVE_OWN_MAX);
}

/** a finished tournament in a few lines (the archive) */
function summaryOf(t) {
  return {
    id: t.id,
    name: t.name,
    status: t.status,
    ai: !!t.ai,
    openQual: t.openQual || undefined,
    season: t.season,
    host: t.host,
    preset: t.cfg.preset,
    teamSize: t.cfg.teamSize,
    size: t.event ? t.event.field.length : t.cfg.size,
    prize: t.cfg.prize,
    startDate: t.startDate,
    endDate: t.endDate,
    lan: t.cfg.lan,
    circuit: t.circuit ? { series: t.circuit.series, tier: t.circuit.tier, short: t.circuit.short, city: t.circuit.city || null, country: t.circuit.country || null } : undefined,
    camps: t.camps || undefined,
    names: t.mixed ? Object.fromEntries(t.mixed.teams.map((x) => [x.carrier, x.name])) : undefined,
    mixed: t.mixed ? { kind: t.mixed.kind, me: t.mixed.me, limit: t.mixed.limit, ages: t.mixed.ages } : undefined,
    cfg: t.cfg,
    result: t.result ? { champion: t.result.champion, runnerUp: t.result.runnerUp, score: t.result.score, own: t.result.own, camp: t.result.camp, flop: t.result.flop, placings: (t.result.placings || []).slice(0, 16) } : null,
    cancelled: t.cancelled || null,
    funder: t.funder ? { id: t.funder.id, kind: t.funder.kind, name: t.funder.name, fee: t.budget && t.budget.fee ? t.budget.fee : 0 } : null,
    money: t.ai ? null : { forecast: { cost: t.budget.forecast.cost, incomeLow: t.budget.forecast.incomeLow, incomeExp: t.budget.forecast.incomeExp, incomeHigh: t.budget.forecast.incomeHigh }, lines: t.budget.lines, net: t.budget.net != null ? t.budget.net : null, ownPrize: t.budget.ownPrize || 0 },
  };
}

// ------------------------------------------------------------------ answers from the window

function answerSponsor(state, data, id, sid, yes) {
  const t = byId(data, id);
  if (!t || t.status !== "announced") return { ok: false, error: "closed" };
  const s = t.sponsors.find((x) => x.id === sid);
  if (!s || s.status !== "offered") return { ok: false, error: "closed" };
  s.status = yes ? "accepted" : "declined";
  s.answered = state.currentDate;
  return { ok: true, status: s.status, amount: s.amount };
}

/** the user's club was invited to another org's tournament */
function answerInvite(state, data, id, yes, env) {
  const t = byId(data, id);
  if (!t || !t.ai || t.status !== "announced") return { ok: false, error: "closed" };
  const row = t.invites.find((r) => r.teamId === state.userTeamId && r.status === "pending");
  if (!row) return { ok: false, error: "closed" };
  row.status = yes ? "accepted" : "declined";
  row.answered = state.currentDate;
  if (t.mixed) {
    // drafted rosters: a no gives the place to somebody else; a captain's yes opens the draft up to his first pick
    const rand = env && env.rand ? env.rand : () => () => 0.5;
    if (!yes) mixedWithoutUser(state, t, { rand });
    else MIX.runDraft(state, t.mixed, rand(`tour:${t.id}:draft:0`), true);
    if (yes) syncMixed(state, t, row);
    return { ok: true, status: row.status, draft: MIX.onClock(t.mixed) };
  }
  if (!yes && env && env.fx && t.host.teamId != null) env.fx.relate(`club:${t.host.teamId}`, `club:${state.userTeamId}`, -0.5, `tournaments: declined ${t.name}`);
  if (!yes) {
    const next = nextReserve(state, t, state.userTeamId);
    if (next != null && !t.invites.some((r) => r.teamId === next)) {
      t.invites.push(inviteRow(next, "replacement", state.currentDate, () => 0.3, t.startDate));
      t.order.push(next);
    }
  }
  return { ok: true, status: row.status };
}

// ------------------------------------------------------------------ requests to hosts

const openAsks = (data) => (data.asks || []).filter((a) => a.status === "pending" || a.status === "counter");

function trimAsks(data) {
  const asks = data.asks || [];
  while (asks.length > HOST_K.keep) {
    const i = asks.findIndex((a) => a.status !== "pending" && a.status !== "counter");
    if (i < 0) break;
    asks.splice(i, 1);
  }
}

/** a host's reasons as one or two sentences */
function reasonsText(fx, reasons, n) {
  return (reasons || [])
    .slice(0, n || 2)
    .map((r) => (TEXT.host.reason[r.key] ? fx.say(TEXT.host.reason[r.key], r.vars || {}) : ""))
    .filter(Boolean)
    .join(" ");
}

/** a counter-offer's conditions as a list */
function changesText(fx, changes) {
  const c = changes || {};
  const out = [];
  if (c.online) out.push(fx.say(TEXT.host.counter.online));
  if (c.production) out.push(fx.say(TEXT.host.counter.production));
  if (c.prize != null) out.push(fx.say(TEXT.host.counter.prize, { money: fx.money(c.prize) }));
  if (c.title) out.push(fx.say(TEXT.host.counter.title, { name: c.title }));
  if (c.play) out.push(fx.say(TEXT.host.counter.play));
  return out.join(", ");
}

const checkSay = (fx, key, vars) => fx.say(TEXT.check[key] || L(key, key), Object.assign({}, vars || {}, { min: fx.money((vars && vars.min) || 0), date: vars && vars.date ? fx.date(vars.date) : "" }));

/**
 * Ask a host to take over a planned tournament. env.hostEnv() -> { hosts, who, plan(cfg) } (main.js). The answer
 * comes in a few days (answerAsks, from daily). Returns { ok, id } or { ok: false, error, vars }.
 */
function askHost(state, data, cfgIn, hostId, env) {
  data.asks = data.asks || [];
  const he = typeof env.hostEnv === "function" ? env.hostEnv() : null;
  if (!he) return { ok: false, error: "hostOff", vars: {} };
  const host = (he.hosts || []).find((h) => h.id === hostId) || null;
  const plan = he.plan(cfgIn);
  const pv = preview(cfgIn, plan);
  const errors = [];
  const vars = Object.assign({}, pv.vars, { lead: HOST_K.lead, host: host ? host.name : "" });
  if (!host) errors.push("hostGone");
  else {
    const b = hostBlocked(host.id, data.asks, state.currentDate, he.who && he.who.difficulty);
    if (b.blocked) {
      errors.push(b.blocked === "pending" ? "hostPending" : "hostCooldown");
      vars.until = b.until;
    }
  }
  if (openAsks(data).length >= HOST_K.maxOpen) errors.push("asksMany");
  errors.push(...pv.errors);
  if (pv.lead != null && pv.lead < HOST_K.lead && !errors.includes("early")) errors.push("hostLead");
  if (errors.length) return { ok: false, error: errors[0], errors: [...new Set(errors)], vars };
  const fx = env.fx;
  const today = state.currentDate;
  data.askSeq = (data.askSeq || 0) + 1;
  const id = `A${data.askSeq}`;
  const wait = HOST_K.answerMin + Math.floor(env.rand(`tour:ask:${id}:wait`)() * (HOST_K.answerMax - HOST_K.answerMin + 1));
  const name = pv.cfg.name || defaultName(pv.cfg, plan.hostName, state.season);
  const ask = { id, hostId: host.id, kind: host.kind, host: host.name, cfg: pv.cfg, name, created: today, answerOn: addDays(today, wait), status: "pending" };
  data.asks.push(ask);
  trimAsks(data);
  const mv = { host: host.name, name, teams: pv.cfg.size, prize: fx.money(pv.cfg.prize), date: fx.date(pv.startDate) };
  fx.mail(fx.say(TEXT.host.askTitle, mv), fx.say(TEXT.host.askBody, mv));
  fx.remember({ type: "tournament:host-asked", text: `asked ${host.name} to host ${name}`, teams: plan.ownId != null ? [plan.ownId] : [], data: { ask: id, host: host.id, kind: host.kind, prize: pv.cfg.prize, size: pv.cfg.size } });
  return { ok: true, id, ask };
}

/** the host took it: the tournament is announced on its money. keep: a failure leaves the request as it was */
function launchAsk(state, data, a, host, cfg, he, env, opts) {
  const fx = env.fx;
  const o = opts || {};
  const plan = he.plan(cfg);
  const pv = preview(cfg, plan);
  const rep = reputation(he.who && he.who.rep).rep;
  const reach = Math.max(Number(host.reach) || 0, plan.hostFollowers || 0);
  const cost = economics(pv.cfg, { field: pv.field, hostRegion: plan.hostRegion, hostFollowers: reach, scale: plan.scale, easy: plan.easy, days: pv.days }).cost;
  const fee = o.titled ? 0 : hostFee(host, rep, cost, plan.scale);
  const funder = { id: host.id, kind: host.kind, name: host.name, relKey: host.relKey || null, userKey: he.who ? he.who.userKey : null, teamId: host.teamId != null ? host.teamId : null, reach: Number(host.reach) || 0, fee, titled: !!o.titled, ask: a.id };
  const res = announce(state, data, cfg, Object.assign({}, plan, { funder }), env);
  if (!res.ok) {
    if (!o.keep) {
      a.status = "failed";
      a.error = res.error;
      a.closed = state.currentDate;
      fx.mail(fx.say(TEXT.host.failTitle, { name: a.name }), fx.say(TEXT.host.failBody, { host: host.name, error: checkSay(fx, res.error, res.vars) }));
    }
    return res;
  }
  a.status = o.status || "yes";
  a.tournament = res.id;
  a.fee = fee;
  a.closed = state.currentDate;
  const t = res.tournament;
  const vars = { host: host.name, name: t.name, cost: fx.money(t.budget.forecast.cost), why: reasonsText(fx, o.reasons || []), fee: fee ? fx.say(TEXT.host.fee, { fee: fx.money(fee) }) : "" };
  fx.mail(fx.say(TEXT.host.yesTitle, vars), fx.say(TEXT.host.yesBody, vars).replace(/ \n/, "\n"));
  fx.note({ kind: "host", ask: a.id, answer: "yes", host: host.name, name: t.name, tournament: t.id });
  fx.remember({ type: "tournament:host-yes", text: `${host.name} hosts ${t.name}`, teams: plan.ownId != null ? [plan.ownId] : [], data: { ask: a.id, host: host.id, kind: host.kind, id: t.id, fee } });
  return res;
}

/** the hosts answer the requests that are due; counter-offers run out */
function answerAsks(state, data, env) {
  const asks = data.asks || [];
  const today = state.currentDate;
  const fx = env.fx;
  let he = null;
  for (const a of asks.slice()) {
    if (a.status === "counter" && a.until && cmpDate(today, a.until) > 0) {
      a.status = "expired";
      a.closed = today;
      fx.mail(fx.say(TEXT.host.counterTitle, { host: a.host, name: a.name }), fx.say(TEXT.host.expiredBody, { host: a.host, name: a.name }));
      continue;
    }
    if (a.status !== "pending" || cmpDate(a.answerOn, today) > 0) continue;
    he = he || env.hostEnv();
    if (!he) {
      a.status = "withdrawn";
      a.closed = today;
      continue;
    }
    a.answered = today;
    const host = (he.hosts || []).find((h) => h.id === a.hostId);
    if (!host) {
      a.status = "failed";
      a.error = "hostGone";
      a.closed = today;
      continue;
    }
    const plan = he.plan(a.cfg);
    const pv = preview(a.cfg, plan);
    if (pv.errors.length) {
      a.status = "failed";
      a.error = pv.errors[0];
      a.closed = today;
      fx.mail(fx.say(TEXT.host.failTitle, { name: a.name }), fx.say(TEXT.host.failBody, { host: host.name, error: checkSay(fx, pv.errors[0], pv.vars) }));
      continue;
    }
    const hctx = hostCtx(pv, he.who, data, today, plan);
    const d = hostDecision(host, pv.cfg, hctx, env.rand(`tour:ask:${a.id}:answer`)());
    a.p = Math.round(d.p * 100) / 100;
    a.reasons = d.reasons.slice(0, 3).map((r) => ({ key: r.key, good: r.d > 0, vars: r.vars || null }));
    const why = reasonsText(fx, d.reasons);
    if (d.answer === "yes") {
      launchAsk(state, data, a, host, pv.cfg, he, env, { reasons: d.reasons });
    } else if (d.answer === "counter") {
      a.status = "counter";
      a.pCounter = Math.round(d.pCounter * 100) / 100;
      a.counter = { changes: d.changes, cfg: d.cfg };
      let until = addDays(today, HOST_K.counterDays);
      const last = addDays(pv.startDate, -MIN_LEAD);
      if (cmpDate(until, last) > 0) until = cmpDate(last, today) >= 0 ? last : today;
      a.until = until;
      fx.mail(fx.say(TEXT.host.counterTitle, { host: host.name, name: a.name }), fx.say(TEXT.host.counterBody, { host: host.name, changes: changesText(fx, d.changes), why, until: fx.date(until) }).replace(/ \n/, "\n"));
      fx.note({ kind: "host", ask: a.id, answer: "counter", host: host.name, name: a.name });
    } else {
      a.status = "no";
      a.closed = today;
      fx.mail(fx.say(TEXT.host.noTitle, { host: host.name, name: a.name }), fx.say(TEXT.host.noBody, { host: host.name, name: a.name, why }));
      fx.note({ kind: "host", ask: a.id, answer: "no", host: host.name, name: a.name });
      fx.remember({ type: "tournament:host-no", text: `${host.name} declined to host ${a.name}`, data: { ask: a.id, host: host.id, kind: host.kind } });
    }
  }
}

/** the user answers a counter-offer: yes announces the changed tournament on the host's money */
function answerCounter(state, data, id, yes, env) {
  const a = (data.asks || []).find((x) => x.id === id);
  if (!a || a.status !== "counter") return { ok: false, error: "closed" };
  const fx = env.fx;
  const he = typeof env.hostEnv === "function" ? env.hostEnv() : null;
  const host = he ? (he.hosts || []).find((h) => h.id === a.hostId) : null;
  if (!yes) {
    a.status = "declined";
    a.closed = state.currentDate;
    if (host && host.relKey && he.who) fx.relate(host.relKey, he.who.userKey, -1, `tournaments: offer for ${a.name} turned down`);
    return { ok: true, status: a.status };
  }
  if (!he) return { ok: false, error: "hostOff" };
  if (!host) return { ok: false, error: "hostGone" };
  const c = a.counter || { changes: {}, cfg: a.cfg };
  const cfg = Object.assign({}, c.cfg, c.changes.title ? { name: c.changes.title } : {});
  const res = launchAsk(state, data, a, host, cfg, he, env, { titled: !!c.changes.title, status: "accepted", keep: true });
  return res.ok ? { ok: true, status: a.status, id: res.id } : { ok: false, error: res.error, vars: res.vars };
}

/** the user takes a request back before the answer */
function withdrawAsk(state, data, id) {
  const a = (data.asks || []).find((x) => x.id === id);
  if (!a || a.status !== "pending") return { ok: false, error: "closed" };
  a.status = "withdrawn";
  a.closed = state.currentDate;
  return { ok: true };
}

/** the requests for the window: open ones and those closed in the last three weeks */
function asksView(data, today) {
  return (data.asks || [])
    .filter((a) => a.status === "pending" || a.status === "counter" || (a.closed && daysBetween(a.closed, today) <= 21))
    .slice()
    .reverse()
    .map((a) => ({
      id: a.id,
      host: a.host,
      kind: a.kind,
      name: a.name,
      status: a.status,
      created: a.created,
      answerOn: a.answerOn,
      until: a.until || null,
      changes: a.status === "counter" && a.counter ? a.counter.changes : null,
      reasons: a.reasons || [],
      tournament: a.tournament || null,
      fee: a.fee || 0,
      error: a.error || null,
      size: a.cfg.size,
      teamSize: a.cfg.teamSize,
      prize: a.status === "counter" && a.counter ? a.counter.cfg.prize : a.cfg.prize,
      lan: a.status === "counter" && a.counter ? a.counter.cfg.lan : a.cfg.lan,
      startDate: a.cfg.startDate,
    }));
}

// ------------------------------------------------------------------ other orgs host too (setting, default off)

/**
 * Now and then a club of the user's region hosts a small online cup; the user's club may be invited.
 * ctx: { cands, rand, scale, calendar }
 */
function maybeAiEvent(state, data, ctx, env) {
  const today = state.currentDate;
  if (data.list.some((t) => t.ai && OPEN.has(t.status))) return null;
  if (data.aiLast && daysBetween(data.aiLast, today) < 21) return null;
  const rand = ctx.rand;
  if (rand() > 1 / 30) return null;
  const region = userRegionOf(state);
  const pool = ctx.cands.filter((c) => c.region === region && !c.own);
  if (pool.length < 10) return null;
  const hostC = pool[3 + Math.floor(rand() * Math.min(20, pool.length - 4))];
  const hostT = teamOf(state, hostC.id);
  const size = pool.length >= 20 && rand() < 0.5 ? 16 : 8;
  const prize = [10000, 15000, 25000, 40000, 60000][Math.floor(rand() * 5)] * (ctx.scale || 1);
  if (!hostT || (Number(hostT.budget) || 0) < prize * 2) return null;
  const type = ["se", "de", "groups"][Math.floor(rand() * 3)];
  const cfg = normalize({ preset: "custom", teamSize: 3, size, format: { type, groupKind: "rr", groups: size / 4, advance: 2, playoff: "se", third: false, reset: true }, bo: { groups: 3, playoffs: 3, semi: 5, final: 5 }, lan: false, production: "basic", prize, dist: "balanced", invite: { mode: "regions", regions: [region] }, includeOwn: false, seeding: "ranking" }).cfg;
  let startD = addDays(today, 14 + Math.floor(rand() * 7));
  const sch = schedule(cfg, size);
  for (let tries = 0; tries < 12; tries++) {
    const endD = addDays(startD, sch.days - 1);
    const hit = (ctx.calendar || []).some((e) => overlaps(startD, endD, e.startDate, e.endDate) && (e.big || e.region === region));
    if (!hit) break;
    startD = addDays(startD, 3);
  }
  const id = `T${++data.seq}`;
  cfg.name = `${hostC.name} ${["Cup", "Clash", "Showdown", "Invitational"][Math.floor(rand() * 4)]}`;
  const inv = inviteList(cfg, pool.filter((c) => c.id !== hostC.id), null, rand);
  const userC = ctx.cands.find((c) => c.own);
  const userInvited = !!userC && userC.region === region && (userC.rank <= size * 2 || rand() < 0.4);
  const list = inv.list.slice(0, userInvited ? size - 1 : size);
  const t = {
    id,
    ai: true,
    name: cfg.name,
    status: "announced",
    created: today,
    season: state.season,
    host: { teamId: hostC.id, name: hostC.name, career: "ai" },
    cfg,
    startDate: startD,
    endDate: addDays(startD, sch.days - 1),
    days: sch.days,
    stagesPlan: sch.stages.map((s) => ({ key: s.key, days: s.days })),
    invites: list.map((teamId) => inviteRow(teamId, "first", today, rand, startD)),
    reserve: inv.list.slice(list.length).concat(inv.reserve),
    order: list.slice(),
    sponsors: [],
    budget: { forecast: { rest: 0, cost: 0, income: [] }, lines: [], paid: 0, received: 0 },
    lineups: {},
    event: null,
    result: null,
  };
  if (userInvited) {
    t.invites.push({ teamId: userC.id, why: "user", status: "pending", sent: today, answerOn: addDays(startD, -2), userInvite: true });
    t.order.push(userC.id);
  }
  data.list.push(t);
  data.aiLast = today;
  if (userInvited && env && env.fx) {
    const fx = env.fx;
    const vars = { host: hostC.name, name: t.name, teams: size, prize: fx.money(prize), format: fx.format(cfg), date: fx.date(startD), until: fx.date(addDays(startD, -2)) };
    fx.mail(fx.say(TEXT.aiInviteTitle, vars), fx.say(TEXT.aiInviteBody, vars));
    fx.note({ kind: "invite", tournament: t.id, name: t.name, host: hostC.name });
  }
  return t;
}

// ------------------------------------------------------------------ our own series model (slots the game does not play)

function poissonDraw(lambda, rand) {
  const l = Math.exp(-Math.max(0, lambda));
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > l && k < 60);
  return k - 1;
}

/** goals per game from the two line-ups' levels (when the game's model is not there) */
function fallbackRates(ra, rb) {
  const share = 1 / (1 + Math.exp(-(ra - rb) / 6));
  const total = 5.2;
  return { home: total * share, away: total * (1 - share), share };
}

/** a series: games until one side has won more than half; a draw goes to overtime. { score, goals, games, winner: 0|1 } */
function simSeries(rates, bestOf, rand, poisson) {
  const need = Math.floor((bestOf || 5) / 2) + 1;
  const draw = typeof poisson === "function" ? poisson : poissonDraw;
  const score = [0, 0];
  const goals = [0, 0];
  const games = [];
  for (let i = 0; i < (bestOf || 5) && score[0] < need && score[1] < need; i++) {
    let a = draw(rates.home, rand);
    let b = draw(rates.away, rand);
    let ot = false;
    if (a === b) {
      ot = true;
      if (rand() < rates.share) a++;
      else b++;
    }
    games.push([a, b, ot]);
    goals[0] += a;
    goals[1] += b;
    score[a > b ? 0 : 1]++;
  }
  return { score, goals, games, winner: score[0] > score[1] ? 0 : 1 };
}

// ------------------------------------------------------------------ a random tournament

/** "Random": a sensible random config (a preset, a size, a format and money that fit) */
function randomConfig(rand, ctx) {
  const r = rand || Math.random;
  const pick = (a) => a[Math.floor(r() * a.length)];
  const keys = PRESET_KEYS.filter((k) => k !== "custom" && (k !== "worldcup" || (ctx.nationsCount || 0) >= 8));
  const cfg = presetConfig(pick(keys), ctx.scale || 1);
  if (cfg.nations) cfg.size = SIZES.filter((n) => n <= ctx.nationsCount).pop();
  else if (cfg.preset !== "open") cfg.size = pick([8, 12, 16, 16, 24, 32].filter((n) => n <= (ctx.maxField || 64)));
  if (cfg.preset === "custom" || r() < 0.4) {
    cfg.format.type = pick(cfg.size >= 8 ? ["se", "de", "groups", "swiss"] : ["se", "de", "league"]);
    cfg.format.groups = cfg.size >= 16 ? 4 : 2;
  }
  cfg.lan = r() < (cfg.prize >= 100000 ? 0.8 : 0.3);
  cfg.venue = cfg.size >= 16 && cfg.lan ? pick(["arena", "stadium", "hall"]) : "hall";
  cfg.production = pick(["basic", "pro", "pro", "premium"]);
  cfg.dist = pick(["top", "balanced", "wide"]);
  cfg.seeding = pick(["ranking", "ranking", "random"]);
  cfg.invite.mode = pick(["ranking", "ranking", "random"]);
  const min = minPrize(cfg, ctx.scale || 1);
  const budget = Math.max(min, (ctx.money || 0) * 0.25);
  cfg.prize = round(clamp(min * (1 + r() * 6), min, Math.max(min, budget)), min >= 10000 ? 5000 : 1000);
  cfg.name = "";
  return normalize(cfg).cfg;
}

// ------------------------------------------------------------------ what the window gets

const STATUS_ORDER = { running: 0, announced: 1, done: 2, cancelled: 3 };

function cardOf(state, t, info) {
  const ownStanding = t.event ? E.standing(t.event, state.userTeamId) : null;
  const userRow = t.invites.find((r) => r.teamId === state.userTeamId) || null;
  let day = null;
  if (t.status === "running") day = clamp(daysBetween(t.startDate, state.currentDate) + 1, 1, t.days);
  return {
    id: t.id,
    name: t.name,
    status: t.status,
    ai: !!t.ai,
    circuit: t.circuit ? { tier: t.circuit.tier, series: t.circuit.series, city: t.circuit.city || t.circuit.country || null, short: t.circuit.short } : null,
    format: t.cfg.format.type,
    roster: t.mixed ? t.mixed.kind : t.camps ? "camps" : null,
    turn: !!t.mixed && t.status === "announced" && MIX.onClock(t.mixed) && !!userRow && userRow.status === "accepted",
    host: t.host.name,
    hostId: t.host.teamId,
    preset: t.cfg.preset,
    teamSize: t.cfg.teamSize,
    size: t.event ? t.event.field.length : t.cfg.size,
    planned: t.cfg.size,
    prize: t.cfg.prize,
    lan: t.cfg.lan,
    startDate: t.startDate,
    endDate: t.endDate,
    day,
    days: t.days,
    accepted: accepted(t).length,
    pending: t.invites.filter((r) => r.status === "pending").length,
    offers: t.sponsors.filter((s) => s.status === "offered").length,
    userInvite: userRow && userRow.userInvite ? userRow.status : null,
    own: ownStanding,
    champion: t.result ? t.result.champion : null,
    championName: t.result ? (t.camps && t.camps[t.result.camp] ? t.camps[t.result.camp].label : info.name(t.result.champion)) : null,
    ownPlace: t.result && t.result.own ? t.result.own.place : null,
    net: t.budget && t.budget.net != null ? t.budget.net : null,
    flop: t.result ? !!t.result.flop : false,
    funder: t.funder ? t.funder.name : null,
    organized: organized(t),
  };
}

function view(state, data, env) {
  const info = (t) => env.info(t);
  const list = data.list.map((t) => cardOf(state, t, info(t))).sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || cmpDate(a.startDate, b.startDate));
  return { today: state.currentDate, list, archive: data.archive.slice().reverse().slice(0, 40), notes: (data.notes || []).slice(-6), asks: asksView(data, state.currentDate) };
}

/** everything about one tournament for its page */
function detail(state, data, id, env) {
  const t = byId(data, id);
  if (!t) {
    const a = (data.archive || []).find((x) => x.id === id);
    return a ? { archived: true, summary: a } : null;
  }
  const info = env.info(t);
  const ev = t.event;
  const ids = new Set([...t.invites.map((r) => r.teamId), ...(ev ? ev.field : [])]);
  if (t.host.teamId != null) ids.add(t.host.teamId);
  const names = {};
  for (const x of ids) names[x] = info.card(x);
  const planned = ev ? null : schedule(Object.assign({}, t.cfg, { days: (t.stagesPlan || []).map((p) => p.days) }), t.cfg.size).stages;
  const stages = ev
    ? ev.stages.map((st) => ({
        key: st.key,
        type: st.type,
        status: st.status || "pending",
        drawn: !!st.drawn,
        from: st.from,
        to: st.to,
        wins: st.wins,
        losses: st.losses,
        lives: st.lives,
        clash: st.drawn && st.type === "clash" ? E.clashTable(ev.slots.filter((s) => s.stageKey === st.key), st.seeds).points : null,
        advance: st.advance,
        expect: st.expect || (st.seeds || []).length || null,
        preview: st.drawn ? null : stagePreview({ type: st.type, lives: st.lives, expect: st.expect || (st.seeds || []).length, wins: st.wins, losses: st.losses, third: st.third, reset: st.reset, groupCount: (st.groupsList || []).length || st.groups, advance: st.advance }),
        groups: (st.groupsList || []).map((g) => ({ letter: g.letter, kind: g.kind, prefix: g.prefix, table: st.drawn ? E.stageTable(ev, st, g, LIB) : [] })),
        slots: ev.slots
          .filter((s) => s.stageKey === st.key)
          .map((s) => ({ id: s.id, stage: s.stage, bracket: s.bracket || null, wave: s.wave, round: s.round, bestOf: s.bestOf, day: s.day, a: s.teamA != null ? s.teamA : null, b: s.teamB != null ? s.teamB : null, ra: s.a, rb: s.b, winner: s.winner != null ? s.winner : null, score: s.score || null, bye: !!s.bye, skipped: !!s.skipped, internal: !!s.internal, fixtureId: s.fixtureId || null })),
      }))
    : planned.map((p) => ({ key: p.key, type: p.type, status: "pending", drawn: false, from: p.from, to: p.to, wins: p.wins, losses: p.losses, lives: p.lives, advance: p.advance, expect: p.expect, preview: stagePreview({ type: p.type, lives: p.lives, expect: p.expect, wins: p.wins, losses: p.losses, third: p.third, reset: p.reset, groupCount: p.groups, advance: p.advance }), groups: [], slots: [] }));
  return {
    id: t.id,
    card: cardOf(state, t, info),
    cfg: t.cfg,
    host: t.host,
    names,
    invites: t.invites.map((r) => ({ teamId: r.teamId, why: r.why, status: r.status, answerOn: r.answerOn, answered: r.answered || null, chance: r.chance != null ? r.chance : null, userInvite: !!r.userInvite })),
    sponsors: t.sponsors.map((s) => ({ id: s.id, name: s.name, tier: s.tier, amount: s.amount, status: s.status, until: s.until || null, arriveOn: s.arriveOn })),
    budget: t.ai || organized(t) ? null : { forecast: t.budget.forecast, lines: t.budget.lines, paid: t.budget.paid, received: t.budget.received, actual: t.budget.actual || null, net: t.budget.net != null ? t.budget.net : null, sponsors: t.budget.sponsors || 0, entry: t.budget.entry || 0, ownPrize: t.budget.ownPrize || 0, refundNow: t.status === "announced" ? refundOf(t, daysBetween(state.currentDate, t.startDate)) : 0, startPayment: t.status === "announced" ? startPayment(t) : null },
    prizes: prizeTable(t.cfg.prize, bandsOf(t.cfg, ev ? ev.field.length : t.cfg.size), ev ? ev.field.length : t.cfg.size),
    placings: ev && ev.stage === "done" ? (t.result ? t.result.placings : []) : [],
    stages,
    stageIndex: ev ? ev.stageIndex || 0 : 0,
    startDate: t.startDate,
    endDate: t.endDate,
    result: t.result,
    cancelled: t.cancelled || null,
    internal: !!t.internal,
    lineups: t.lineups || {},
    mixed: MIX.view(state, t),
    camps: t.camps || null,
    funder: t.funder ? { id: t.funder.id, kind: t.funder.kind, name: t.funder.name, fee: t.funder.fee || 0, titled: !!t.funder.titled } : null,
  };
}

/** calendar entries for the events engine (and the game's calendar) */
function calendar(state, data) {
  return (data.list || [])
    .filter((t) => OPEN.has(t.status) || t.status === "done")
    .map((t) => ({ id: t.id, name: t.name, startDate: t.startDate, endDate: t.endDate, stage: t.status === "running" ? (t.event && t.event.stageIndex < t.event.stages.length - 1 ? "groups" : "playoffs") : t.status === "done" ? "done" : "pending", page: "tournaments.main", mode: t.cfg.teamSize, source: "self", roster: t.mixed ? t.mixed.kind : t.camps ? "camps" : null, format: t.cfg.format.type, prize: t.cfg.prize, tier: t.circuit ? t.circuit.tier : t.ai ? "region" : "own", short: t.circuit ? t.circuit.short : null, lan: !!t.cfg.lan, city: t.circuit ? t.circuit.city || t.circuit.country : null, matchDays: t.circuit ? t.circuit.matchDays : null, mine: !!(t.invites || []).find((r) => r.teamId === state.userTeamId && r.status === "accepted") || (!t.ai && t.cfg.includeOwn !== false) }));
}

/** a store migration hook (version 1 is the first) */
const MIGRATIONS = {};

module.exports = {
  STORE_VERSION,
  clubBusy,
  clubGone,
  ORGANIZED_PER_SEASON,
  organizedIn,
  announceOrganized,
  openQualifier,
  finishQualifier,
  syncMixed,
  mixedWithoutUser,
  mixedReseat,
  trimArchive,
  draftPick,
  pointsFor,
  FORMAT_TYPES,
  MIGRATIONS,
  PRESETS,
  PRESET_KEYS,
  PRODUCTION,
  VENUE,
  STAFF,
  TRAVEL,
  LICENCE,
  DIST,
  CUSTOM_BANDS,
  SIZES,
  BO,
  MIN_LEAD,
  MIN_FIELD,
  REFUND_DAYS,
  TEXT,
  fill,
  newData,
  baseConfig,
  presetConfig,
  normalize,
  stagesFor,
  schedule,
  candidates,
  nationCandidates,
  lineupOf,
  inviteList,
  seedField,
  seasonCalendar,
  seasonEnd,
  clashes,
  busyOf,
  overlaps,
  minPrize,
  economics,
  leadFactor,
  refundOf,
  actualIncome,
  bandsOf,
  formatBands,
  presetBands,
  stagePreview,
  seedOrder,
  swissOut,
  positionShares,
  payouts,
  prizeTable,
  acceptChance,
  sponsorOffers,
  HOST_KINDS,
  HOST_K,
  BRAND_SIZE,
  SPONSOR_NAMES,
  hostCap,
  brandSize,
  brandPicks,
  reputation,
  eventSize,
  chanceBand,
  hostTrack,
  hostBlocked,
  hostChance,
  hostCounter,
  hostDecision,
  hostFee,
  hostCtx,
  hostOffers,
  askHost,
  answerAsks,
  answerCounter,
  withdrawAsk,
  asksView,
  changesText,
  reasonsText,
  preview,
  defaultName,
  announce,
  cancel,
  daily,
  startPayment,
  sponsorsDue,
  INCOME_K,
  EASY,
  start,
  progress,
  finish,
  summaryOf,
  answerSponsor,
  answerInvite,
  maybeAiEvent,
  fallbackRates,
  simSeries,
  randomConfig,
  view,
  detail,
  calendar,
  accepted,
};
