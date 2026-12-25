"use strict";

/**
 * A new historical career: the clubs and players of a season as they were, made into a career by the game itself
 * (engine generateLeague), then handed to the season engine (engine/history.js) for its calendar.
 * Based on the starter of "RLCS Historical Career", see CREDITS.md.
 */

const pictures = require("./engine/pictures");

const REGION_ORDER = ["eu", "na", "oce", "sam", "mena", "apac", "apacn", "apacs", "ssa"];

/** the seasons a career can start in, for the start page */
function seasons(data) {
  return data.eras
    .map((era, i) => ({ key: era.key, season: i + 1, label: era.label, start: era.start, end: era.end, events: era.events.length, rivals: era.events.some((e) => e.division === "rlrs"), regions: regionsOf(data, era).map((r) => r.id) }))
    .filter((s) => s.events && s.regions.length);
}

function invitedKeys(era) {
  return new Set(era.events.flatMap((e) => e.invitedClubs || []).map((c) => c.key));
}

/** a season's regions with the clubs you can take over, strongest first */
function regionsOf(data, era) {
  const live = new Set(era.events.filter((e) => !["cancelled", "unannounced"].includes(e.status)).map((e) => e.region));
  const invited = invitedKeys(era);
  const by = new Map();
  for (const t of (data.rosters[era.key] || { teams: [] }).teams) {
    if (!live.has(t.region) && !invited.has(t.key)) continue;
    if (!t.starters || t.starters.length < 3) continue;
    if (!by.has(t.region)) by.set(t.region, []);
    by.get(t.region).push(t);
  }
  return [...by].sort((a, b) => REGION_ORDER.indexOf(a[0]) - REGION_ORDER.indexOf(b[0])).map(([id, clubs]) => ({ id, clubs }));
}

const strengthOf = (t) => Math.round(t.starters.slice(0, 3).reduce((n, p) => n + p.rating, 0) / Math.min(3, t.starters.length));

/** the clubs of a season's region for the start page */
function clubs(data, eraKey, region) {
  const era = data.eras.find((e) => e.key === eraKey);
  if (!era) throw new Error(`unknown season ${eraKey}`);
  const r = regionsOf(data, era).find((x) => x.id === region);
  return (r ? r.clubs : [])
    .map((t) => ({
      key: t.key,
      name: t.name,
      tag: t.tag,
      colors: t.colors,
      logo: pictures.has(t.logo) ? `custom:${t.logo}` : pictures.crest({ name: t.name, abbrev: t.tag, colors: t.colors }),
      strength: strengthOf(t),
      qualifier: t.level === "qualifier",
      players: [...t.starters, ...(t.substitutes || [])].slice(0, 4).map((p) => ({ name: p.name, nation: p.nation || p.country || null, rating: p.rating, age: p.age || null, photo: pictures.photo(p.photo) })),
    }))
    .sort((a, b) => Number(a.qualifier) - Number(b.qualifier) || b.strength - a.strength || a.name.localeCompare(b.name));
}

/**
 * @param {any} engine the game's engine functions: { generateLeague, historicalStart, makeRand, teamById, playerById, ensureObjectives }
 * @param {any} data the recorded RLCS
 * @param {any} q { era, club, mode, playerName, playerNation, playerRating, playerAge, seriesLength, difficulty, botSystem, eraBots }
 */
function build(engine, data, q) {
  const season = data.eras.findIndex((e) => e.key === q.era) + 1;
  const era = data.eras[season - 1];
  if (!era) throw new Error(`unknown season ${q.era}`);
  const source = data.rosters[era.key];
  const picked = source.teams.find((t) => t.key === q.club);
  if (!picked) throw new Error(`unknown club ${q.club}`);
  const player = q.mode === "player";
  // two clubs of one name (two regions): the engine finds yours by its name
  const double = source.teams.some((t) => t !== picked && t.name === picked.name);
  const startName = double ? `${picked.name} [${picked.key}]` : picked.name;
  const row = (p) => ({ ...p, nation: p.nation || p.country, custom: true, photo: pictures.photo(p.photo) || undefined });
  const regions = [...new Set(source.teams.map((t) => t.region))].map((id) => ({
    id,
    name: id,
    short: id.toUpperCase(),
    teams: source.teams
      .filter((t) => t.region === id)
      .map((t) => ({ name: t === picked ? startName : t.name, abbrev: t.tag, colors: t.colors, seed: t.seed, custom: true, logo: pictures.has(t.logo) ? `custom:${t.logo}` : null, logoLum: t.logoLum || 0, players: [...t.starters, ...(t.substitutes || [])].slice(0, 4).map(row) })),
  }));
  const preset = q.seriesLength && q.seriesLength !== "historical" ? q.seriesLength : null;
  const startDate = (era.transferWindows || []).find((w) => w.kind === "pre-season")?.from || era.start;
  const state = engine.generateLeague(
    {
      historical: true, // World plus leaves this world alone
      leagueName: "RLCS History",
      teamName: startName,
      playerName: player ? String(q.playerName || "").trim().slice(0, 24) || "You" : String(q.managerName || "").trim().slice(0, 24) || "Manager",
      playerNation: q.playerNation || null,
      playerRating: player ? q.playerRating : null,
      playerAge: player && q.playerAge ? Number(q.playerAge) : null,
      mode: player ? "player" : undefined,
      real: { season: 2027, regions },
      difficulty: q.difficulty || "professional",
      seriesLength: preset || undefined,
      botSystem: q.botSystem || "switching",
      calendar: "rlcs",
      economy: "real",
      startDate: player ? startDate : era.start,
    },
    engine.makeRand(Number(era.start.replaceAll("-", "")) + Number(q.seed || 0))
  );
  const byName = new Map(source.teams.map((t) => [`${t.region}:${t.name}`, t]));
  const players = new Map(state.players.map((p) => [p.id, p]));
  for (const team of state.teams) {
    if (team.name === startName) team.name = picked.name;
    const club = byName.get(`${team.region}:${team.name}`);
    if (!club) throw new Error(`club without a record: ${team.name}`);
    team.historyKey = club.key;
    if (!team.logo) team.logo = pictures.crest(team);
    [...club.starters, ...(club.substitutes || [])].slice(0, 4).forEach((r, i) => {
      const own = team.playerIds.map((id) => players.get(id)).filter((x) => x && !x.isUser);
      const p = own.find((x) => x.name === r.name && !x.historyKey) || own[i];
      if (!p || !p.custom) throw new Error(`player without a record: ${team.name} / ${r.name}`);
      p.historyKey = r.key;
      p.historyBaseline = r.rating;
      p.historyAge = p.age;
      p.historyOwner = team.id;
    });
  }
  // only the people of that time: no made-up squad filler, no free agents of 2027
  state.players = state.players.filter((p) => p.isUser || p.historyKey);
  const left = new Set(state.players.map((p) => p.id));
  for (const t of state.teams) {
    t.playerIds = t.playerIds.filter((id) => left.has(id));
    t.lineup = [...new Set([...t.lineup.filter((id) => left.has(id)), ...t.playerIds])].slice(0, 3);
  }
  state.nextId = Math.max(state.nextId, ...state.players.map((p) => p.id + 1));
  state.fixtures = [];
  state.events = [];
  delete state.intl;
  delete state.duels;
  state.lastResultSeq = 0;
  state.world = { name: "RLCS History" };
  state.historical = { version: 1, inactive: [], userTransfers: [], botsV3Applied: true };
  if (preset) state.historical.useSeriesPreset = true;
  if (q.eraBots) state.historical.eraBots = true;
  state.season = season;
  engine.historicalStart(state, data);
  if (data.openingBerths && data.openingBerths[era.key]) {
    // places from the season before (who was in the Grid, the Rival Series ...): only the qualification reads them
    const ids = new Map(state.teams.map((t) => [t.historyKey, t.id]));
    state.historical.priorEvents = Object.fromEntries(Object.entries(data.openingBerths[era.key]).map(([stage, keys]) => [stage, { standings: keys.map((key) => ({ teamId: ids.get(key) ?? null })) }]));
  }
  const mine = engine.teamById(state, state.userTeamId);
  if (!mine || mine.historyKey !== picked.key) throw new Error("the career did not start at the picked club");
  if (player) {
    delete state.objectives;
    engine.ensureObjectives(state);
  }
  return { state, club: mine.name, label: era.label };
}

module.exports = { seasons, clubs, build, regionsOf };
