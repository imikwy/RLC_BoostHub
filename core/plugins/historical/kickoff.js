"use strict";

/**
 * Past seasons in Kick Off: each side can be a club of any recorded season, "FlipSid3 Tactics of Season 1 against
 * Cloud9 of Season 6". The window (kickoff-ui.js) says which seasons it wants with the game's own calls
 * (kickoffSetup and kickoffStart: { rlcSeasons: { home: "1", away: "6" } }); here their clubs join the league the game
 * makes for Kick Off, as regions of their own. The game's league itself is never changed.
 *
 * A club has the line-up it ended the season with (the one that played its finals). Ids are the same every time a
 * season is asked for: the window keeps them between the two calls.
 */

const R = require("./records");
const pictures = require("./pictures");
const { REGION, REGION_ORDER } = require("./squads");
const { SINCE } = require("./cars");

/** ids of a season's clubs and players: far above the game's own, below its Kick Off fixtures (2,000,000) */
const idBase = (season) => 1000000 + season * 10000;
/** the regions the game itself has (its map, its rules); the old Asian ones belong to one of them */
const gameRegion = (r) => (/^apac/.test(r) ? "apac" : r);
/** "GarrettG (S5)": a player who meets himself (the match tells cars apart by their names) */
const short = (era) => (/^Season /.test(era.label) ? "S" + era.key : era.label);

/** the seasons somebody asked for, each once: ["1", "6"] */
function wanted(q) {
  const s = (q && q.rlcSeasons) || {};
  const known = new Set(R.read().eras.map((e) => e.key));
  return [...new Set([s.home, s.away].map((k) => (k == null ? "" : String(k))))].filter((k) => known.has(k));
}

/**
 * @param {string} key the season @param {{ makeCustomPlayer: Function, kitOptionsFor?: Function, photo?: (key: string) => any, art?: (key: string) => string|null, style?: (p: any) => any }} game
 * @returns {{ teams: any[], players: any[], regions: any[] }}
 */
function clubsOf(key, game) {
  const data = R.read();
  const era = data.eras.find((e) => e.key === key);
  const league = new Set(era.events.filter((e) => /\/league$/.test(e.key)).map((e) => e.region));
  const base = idBase(era.season);
  let teamId = base;
  let playerId = base + 1000;
  const teams = [];
  const players = [];
  const views = new Map();
  for (const c of era.clubs) {
    const lineup = c.by[c.by.length - 1];
    const ids = [...new Set(lineup.slice(1, 3).flat())];
    if (ids.length < 3) continue;
    const look = data.looks[c.key];
    const logo = pictures.crest(c.name, look, era.key);
    const team = { id: teamId++, name: c.name, region: gameRegion(c.region), abbrev: look.tag, logo, logoLum: pictures.lumOf(logo, c.name), colors: look.colors.slice(), playerIds: [], lineup: [], budget: 0, wageBudget: 0, followers: 0, custom: true, historyKey: c.key, historySeason: era.season };
    const squad = ids.map((id) => {
      const r = R.person(id, era.season);
      const p = game.makeCustomPlayer({ name: r.name, nation: r.nation, rating: r.rating, age: r.age, potential: r.potential }, { id: playerId++, teamId: team.id });
      p.historyKey = id;
      p.gamePhoto = pictures.photo(r.name, r.nation) || undefined;
      players.push(p);
      team.playerIds.push(p.id);
      const face = p.gamePhoto && game.photo ? game.photo(p.gamePhoto) : null;
      return { id: p.id, name: r.name, rating: p.rating, age: p.age || null, nation: r.nation, ...(face || {}) };
    });
    team.lineup = team.playerIds.slice(0, 3);
    teams.push(team);
    if (!views.has(c.region)) views.set(c.region, []);
    const strength = Math.round(squad.slice(0, 3).reduce((n, p) => n + p.rating, 0) / 3);
    const kits = era.start >= SINCE.decals && game.kitOptionsFor ? game.kitOptionsFor(c.name) : [];
    views.get(c.region).push({ second: c.level === 0 || (league.has(c.region) && c.level < 2), strength, club: { id: team.id, name: c.name, abbrev: team.abbrev, logo, colors: team.colors, custom: true, region: c.region, kits, squad } });
  }
  const regions = REGION_ORDER.filter((r) => views.has(r)).map((r) => {
    const id = `rlch-${era.key}-${r}`;
    const list = views.get(r).sort((a, b) => Number(a.second) - Number(b.second) || b.strength - a.strength || a.club.name.localeCompare(b.club.name));
    const [name, tag] = REGION[r];
    return { id, name, short: tag, rlcSeason: era.key, rlcLabel: era.label, rlcRegion: r, clubs: list.map((x) => ({ ...x.club, region: id, regionName: `${name} · ${era.label}` })) };
  });
  return { teams, players, regions };
}

/** the game's Kick Off league with the clubs of these seasons in it: a new one, the game's stays as it is */
function join(base, parts) {
  if (!parts.length) return base;
  return {
    ...base,
    regions: [...base.regions, ...parts.flatMap((p) => p.regions)],
    state: { ...base.state, teams: [...base.state.teams, ...parts.flatMap((p) => p.teams)], players: [...base.state.players, ...parts.flatMap((p) => p.players)] },
  };
}

/**
 * The starters of both sides need names of their own (the game refuses the match otherwise). When somebody meets
 * himself or a namesake, the one of a past season gets the season behind his name.
 */
function tellApart(state, q) {
  const size = [1, 2, 3].includes(Number(q.teamSize)) ? Number(q.teamSize) : 3;
  const byId = new Map(state.players.map((p) => [p.id, p]));
  const of = (side) => ((q.lineups || {})[side] || []).slice(0, size).map((id) => byId.get(Number(id))).filter(Boolean);
  const eraOf = (p) => (p.historyKey && p.id >= idBase(0) ? R.read().eras[Math.floor((p.id - idBase(0)) / 10000) - 1] : null);
  const same = (s) => String(s).trim().toLowerCase();
  const home = of("home");
  const changed = new Map();
  for (const b of of("away")) {
    const a = home.find((x) => same(x.name) === same(b.name));
    if (!a) continue;
    // (both of a past season: each says his)
    for (const p of [a, b]) {
      const era = eraOf(p);
      if (era) changed.set(p.id, { ...p, name: `${p.name} (${short(era)})`, historyName: p.name });
    }
    if (eraOf(a) && eraOf(a) === eraOf(b)) changed.set(b.id, { ...b, name: `${b.name} 2`, historyName: b.name }), changed.delete(a.id);
  }
  return changed.size ? { ...state, players: state.players.map((p) => changed.get(p.id) || p) } : state;
}

/** the day a club of a past season is from ("2018-09-01"), null for a club of today */
const dayOf = (team) => (team && team.historySeason && team.id >= idBase(0) ? (R.read().eras[team.historySeason - 1] || {}).start || null : null);

module.exports = { wanted, clubsOf, join, tellApart, dayOf, idBase };
