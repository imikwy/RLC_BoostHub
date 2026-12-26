"use strict";

/**
 * A new historical career: what the start page offers, and the career itself. The game makes the league out of the clubs
 * and players on record (its own generateLeague), then the season engine (season.js) begins the season.
 */

const R = require("./records");
const pictures = require("./pictures");
const { REGION_ORDER, lineupFrom } = require("./squads");
const { PRESEASON } = require("./season");
const { draft } = require("./rosters");
const { addDays } = require("../ewc/engine").dates;

/** the clubs of a season that had a line-up when it began */
const clubsOf = (era) => era.clubs.filter((c) => c.by[0] && c.by[0][0] === 0);
const strengthOf = (era, c) => Math.round(c.by[0][1].reduce((n, id) => n + era.ratings[id], 0) / 3);

/** the seasons a career can start in */
function seasons() {
  return R.read().eras.map((era) => {
    const open = new Set(era.events.map((e) => e.region));
    const regions = new Set(clubsOf(era).map((c) => c.region));
    return { key: era.key, season: era.season, label: era.label, start: era.start, end: era.end, events: era.events.length, rivals: era.events.some((e) => e.div === "rlrs"), regions: REGION_ORDER.filter((r) => open.has(r) && regions.has(r)) };
  });
}

/** the clubs of a region, the big ones first */
function clubs(eraKey, region) {
  const data = R.read();
  const era = data.eras.find((e) => e.key === eraKey);
  if (!era) throw new Error(`unknown season ${eraKey}`);
  const league = era.events.some((e) => e.key === `${region}/league`);
  return clubsOf(era)
    .filter((c) => c.region === region)
    .map((c) => {
      const look = data.looks[c.key];
      return {
        key: c.key,
        name: c.name,
        tag: look.tag,
        colors: look.colors,
        logo: pictures.crest(c.name, look, era.key),
        strength: strengthOf(era, c),
        qualifier: c.level === 0 || (league && c.level < 2),
        players: c.by[0]
          .slice(1)
          .flat()
          .map((id) => R.person(id, era.season))
          .map((p) => ({ name: p.name, nation: p.nation, rating: p.rating, age: p.age })),
      };
    })
    .sort((a, b) => Number(a.qualifier) - Number(b.qualifier) || b.strength - a.strength || a.name.localeCompare(b.name));
}

/**
 * @param {{ generateLeague: Function, makeRand: Function, begin: (state: any) => void, ensureObjectives: Function }} game
 * @param {any} q what the start page sent (main.js clean)
 */
function build(game, q) {
  const drafted = q.rosters === "draft" ? draft(q.era, { club: q.club, seed: q.draftSeed, picks: q.picks, auto: true, makeRand: game.makeRand }).squads : null;
  const data = R.read();
  const era = data.eras.find((e) => e.key === q.era);
  if (!era) throw new Error(`unknown season ${q.era}`);
  const all = clubsOf(era);
  const picked = all.find((c) => c.key === q.club);
  if (!picked) throw new Error(`unknown club ${q.club}`);
  const player = q.mode === "player";
  const names = new Map(); // the name a club goes into the game with -> the club (two regions may have one of a name)
  const nameOf = new Map();
  for (const c of all) {
    const name = names.has(c.name) ? `${c.name} [${c.key}]` : c.name;
    names.set(name, c);
    nameOf.set(c, name);
  }
  const people = (c) => (drafted ? drafted.get(c.key) || [] : c.by[0].slice(1).flat().slice(0, 4)).map((id) => R.person(id, era.season));
  const strengthNow = (c) => people(c).slice(0, 3).reduce((n, p) => n + p.rating, 0);
  const regions = REGION_ORDER.filter((r) => all.some((c) => c.region === r)).map((id) => ({
    id,
    name: id,
    short: id.toUpperCase(),
    teams: all
      .filter((c) => c.region === id)
      .sort((a, b) => strengthNow(b) - strengthNow(a))
      .map((c, i) => ({ name: nameOf.get(c), abbrev: data.looks[c.key].tag, colors: data.looks[c.key].colors, seed: i + 1, custom: true, logo: null, players: people(c).map((p) => ({ name: p.name, nation: p.nation, rating: p.rating, age: p.age, potential: p.potential, custom: true })) })),
  }));
  const preset = q.seriesLength && q.seriesLength !== "historical" ? q.seriesLength : null;
  const state = game.generateLeague(
    {
      historical: true, // World plus leaves this world alone
      leagueName: "RLCS History",
      teamName: nameOf.get(picked),
      playerName: player ? q.playerName || "You" : q.playerName || "Manager",
      playerNation: q.playerNation || null,
      playerRating: player ? q.playerRating : null,
      playerAge: player && q.playerAge ? q.playerAge : null,
      mode: player ? "player" : undefined,
      real: { season: 2027, regions },
      difficulty: q.difficulty || "professional",
      seriesLength: preset || undefined,
      botSystem: q.botSystem || "switching",
      calendar: "rlcs",
      economy: "real",
      startDate: addDays(era.start, -PRESEASON),
    },
    game.makeRand(Number(era.start.replaceAll("-", "")) + Number(q.seed || 0))
  );

  // the game's clubs and players get their names on record; the squad filler it made up goes
  const byId = new Map(state.players.map((p) => [p.id, p]));
  for (const t of state.teams) {
    const c = names.get(t.name);
    if (!c) continue;
    t.historyKey = c.key;
    t.name = t.historyName = c.name;
    const made = t.playerIds.map((id) => byId.get(id)).filter((p) => p && !p.isUser);
    for (const r of people(c)) {
      const p = made.find((x) => x.name === r.name && !x.historyKey);
      if (p) Object.assign(p, { historyKey: r.key, historyBaseline: r.rating, historyName: r.name });
    }
  }
  state.players = state.players.filter((p) => p.isUser || p.historyKey);
  const left = new Set(state.players.map((p) => p.id));
  for (const t of state.teams) {
    t.playerIds = t.playerIds.filter((id) => left.has(id));
    t.lineup = lineupFrom(t.lineup.filter((id) => left.has(id)), t.playerIds);
  }
  state.teams = state.teams.filter((t) => t.historyKey);
  state.nextId = Math.max(state.nextId, ...state.players.map((p) => p.id + 1));
  state.fixtures = [];
  state.events = [];
  delete state.intl;
  delete state.duels;
  state.lastResultSeq = 0;
  state.world = { name: "RLCS History" };
  state.season = era.season;
  state.currentDate = state.startDate;
  state.historical = { version: 2, inactive: [], marked: 1 };
  if (q.rosters === "free" || q.rosters === "draft") state.historical.rosters = q.rosters;
  if (preset) state.historical.useSeriesPreset = true;
  if (q.eraBots) state.historical.eraBots = true;
  game.begin(state);
  const mine = state.teams.find((t) => t.id === state.userTeamId);
  if (!mine || mine.historyKey !== picked.key) throw new Error("the career did not start at the picked club");
  if (player) {
    delete state.objectives;
    game.ensureObjectives(state);
  }
  return { state, club: mine.name, label: era.label };
}

module.exports = { seasons, clubs, build };
